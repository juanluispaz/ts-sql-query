import type { AnyType, OptionalityOf, ValueSourceLike, ValueSource, ValueSourceOfType, ValueTypeOf } from './base.js'
import type { CombinedOptionality, CombinedOptionalityOfUnion, OptionalType, OptionalTypeOfValue, OptionalValueType } from './valueSource.js'
import type { DataTypeClass } from './dataTypeClass.js'
import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { optionalType, source, valueSourceType, valueTypedAny } from '../vocabulary/marks.js'

/** Whether an argument of a fragment can be null: `'optional'`, or never: `'required'` */
type ArgumentOptionalType = 'required' | 'optional'
/**
 * What an argument of a fragment takes: `'value'` only a value from JavaScript (`valueArg`), `'combined'` a value or a
 * value source (`arg`)
 */
type ArgumentMode = 'value' | 'combined'

/** An argument of a fragment built with arguments, of its data type: what `arg` and `valueArg` of the connection give */
export class Argument<TYPE extends AnyType, OPTIONAL_TYPE extends ArgumentOptionalType, MODE extends ArgumentMode> {
    /** The class of its data type */
    readonly typeClass: DataTypeClass
    /** Whether the argument can be null: `'required'` or `'optional'` */
    readonly optionalType: OPTIONAL_TYPE
    /** Whether the argument takes only a value (`'value'`) or a value or a value source (`'combined'`) */
    readonly mode: MODE
    /** The type adapter of the argument's value, when it has one */
    readonly adapter?: TypeAdapter | undefined
    declare [valueSourceType]: TYPE

    /** An argument of the data type, optionality and mode given, with its type adapter; `arg` and `valueArg` of the connection create it */
    constructor(typeClass: DataTypeClass, optionalType: OPTIONAL_TYPE, mode: MODE, adapter?: TypeAdapter) {
        this.typeClass = typeClass
        this.optionalType = optionalType
        this.mode = mode
        this.adapter = adapter
    }
}

/** The type of the value an argument takes */
export type TypeOfArgument<ARG> = ARG extends Argument<infer TYPE, infer OPTIONAL_TYPE, any> ? ValueTypeOf<TYPE> | OptionalValueType<OPTIONAL_TYPE> : never

/** The value source an argument is inside the fragment */
export type MapArgumentToValueSource<SOURCE extends NSource, ARG> =
    ARG extends Argument<infer TYPE, infer OPTIONAL_TYPE, any> ? ValueSource<SOURCE, TYPE, OPTIONAL_TYPE> : never

/**
 * The optionalities of the value source a required argument takes: any but optional, as an operand of an operation of
 * the library (a required column of a left join, a value required in an optional object)
 */
export type RequiredArgumentOptionalType = 'required' | 'requiredInOptionalObject' | 'originallyRequired'

/**
 * What the function of a fragment takes for an argument as a value source: of the optionality given for a required
 * argument, of any optionality for an optional one; an argument that takes only a value, none
 */
export type ArgForFn<SOURCE extends NSource, ARG, OPTIONAL_TYPE extends RequiredArgumentOptionalType = RequiredArgumentOptionalType> =
    ARG extends Argument<infer TYPE, infer ARG_OPTIONAL_TYPE, infer MODE>
        ? MODE extends 'value'
            ? never
            : 'required' extends ARG_OPTIONAL_TYPE
              ? ValueSourceLike<SOURCE, TYPE, OPTIONAL_TYPE>
              : ValueSourceLike<SOURCE, TYPE, any>
        : never

/** What the function of a fragment takes for an argument as a value source, of any source */
export type ArgBaseTypeForFn<ARG> = ArgForFn<any, ARG>

/**
 * The value source a call of the function of a fragment gives: the data type of the fragment, and its optionality
 * combined with the one of the value sources given to its required arguments, as an operation of the library combines
 * the optionality of its operands
 */
export type ResultOfFragmentCall<SOURCE extends NSource, RESULT, ARGUMENTS_OPTIONAL_TYPE extends OptionalType> =
    RESULT extends ValueSourceOfType<any, infer TYPE, infer OPTIONAL_TYPE>
        ? ValueSource<SOURCE, TYPE, CombinedOptionality<OPTIONAL_TYPE, CombinedOptionalityOfUnion<ARGUMENTS_OPTIONAL_TYPE>>>
        : never

/**
 * What a fragment takes for an argument besides its value and its value source, with its own type parameter (`V1`…):
 * no value has it, so only a value typed `any` is inferred there; any other value gives the type parameter no inference
 * or one this type rejects, and it stays this type. A symbol, so that comparing a value source with it fails at once,
 * named for the errors of a wrong argument, which list it among the types the argument takes
 */
export type ValueTypedAny = symbol & { readonly [valueTypedAny]: never }

/**
 * The optionality a value typed `any` given to an argument of `FragmentFunctionN` and `FragmentFunctionIfValueN` adds to
 * the result, next to the optionality inferred from its value source (`O1`…): `'optional'` for a required argument, as
 * an operation of the library with an `any` operand is, none (never) for an optional one, the fragment says what it
 * gives for a null, and none when the value isn't typed `any`. VALUE is the type parameter of ValueTypedAny: `0 extends
 * VALUE` asks whether it is `any` (`1 & VALUE` would be reduced to never by its constraint, a symbol). A union member
 * apart from `O1`…, so a call without `any` instantiates it with ValueTypedAny, one instantiation per argument of the
 * fragment for every call (src/COMPILER.md)
 */
export type OptionalityOfArgumentTypedAny<ARG, VALUE> = 0 extends VALUE
    ? ARG extends { readonly optionalType: infer ARG_OPTIONAL_TYPE }
        ? 'required' extends ARG_OPTIONAL_TYPE
            ? 'optional'
            : never
        : never
    : never

/**
 * The optionality the value sources given to the required arguments add to the result of a call: none for an
 * aggregate fragment, whose `EXTRA_SOURCE` is its mark of an aggregate; it gives the optionality it declares, as
 * `count` of a column of a left join is required
 */
export type OptionalityOfRequiredArguments<EXTRA_SOURCE extends NSource, ARGUMENTS_OPTIONAL_TYPE extends OptionalType> = [EXTRA_SOURCE] extends [never]
    ? ARGUMENTS_OPTIONAL_TYPE
    : 'required'

/**
 * The optionality of a call of a maybe-optional fragment: the one its arguments give, and, for an aggregate fragment,
 * whose `EXTRA_SOURCE` is its mark of an aggregate, the one it declares too, as `max` over no rows is null
 */
export type OptionalityOfMaybeOptionalCall<EXTRA_SOURCE extends NSource, RESULT, ARGUMENTS_OPTIONAL_TYPE extends OptionalType> = [EXTRA_SOURCE] extends [never]
    ? ARGUMENTS_OPTIONAL_TYPE
    : CombinedOptionality<OptionalityOf<RESULT>, ARGUMENTS_OPTIONAL_TYPE>

/** An argument that takes only a value is required inside the fragment of an if-value builder: it is there only with a value */
type RequiredArgumentWhenValueMode<ARG> =
    ARG extends Argument<infer TYPE, any, infer MODE> ? (MODE extends 'value' ? Argument<TYPE, 'required', MODE> : ARG) : never

/** The value source an argument is inside the fragment of an if-value builder */
export type ArgForBuilderIfValue<SOURCE extends NSource, ARG> = MapArgumentToValueSource<SOURCE, RequiredArgumentWhenValueMode<ARG>>

/**
 * The source of what a call of the function of a fragment gives for an argument: the source of each value source of a
 * union, none for a value (also one typed `any`)
 */
export type SourceOfArgumentGiven<VALUE> = 0 extends 1 & VALUE ? never : VALUE extends { [source]: infer SOURCE extends NSource } ? SOURCE : never

/**
 * The optionalities of what a call of the function of a fragment gives for an argument, one for each member of a union:
 * `CombinedOptionalityOfUnion` combines them; a value without a type (`any`) is optional
 */
export type OptionalityOfArgumentGiven<VALUE> = 0 extends 1 & VALUE
    ? 'optional'
    : VALUE extends { [optionalType]: infer OPTIONAL_TYPE extends OptionalType }
      ? OPTIONAL_TYPE
      : OptionalTypeOfValue<VALUE>

/** The source of the result of a call of the function of a fragment: the sources of its value sources, or `NO_SOURCE` when every argument is a value */
export type SourceOfFragmentCall<NO_SOURCE extends NSource, SOURCES extends NSource> = [SOURCES] extends [never] ? NO_SOURCE : SOURCES
