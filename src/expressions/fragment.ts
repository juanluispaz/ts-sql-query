import type { optionalType } from '../vocabulary/marks.js'
import type { NSource } from '../vocabulary/sourceName.js'
import type { CombinedOptionality, CombinedOptionalityOfUnion, OptionalType, TypedValueSource, ValueSourceOf } from '../typeSystem/valueSource.js'

import type {
    ArgBaseTypeForFn,
    ArgForBuilderIfValue,
    MapArgumentToValueSource,
    OptionalityOfArgumentGiven,
    OptionalityOfRequiredArgumentGiven,
    OptionalityOfRequiredArguments,
    ResultOfFragmentCall,
    SourceOfArgumentGiven,
    SourceOfFragmentCall,
    TypeOfArgument,
} from '../typeSystem/arguments.js'
import type { LogicalValueSourceLike, RemapValueSourceTypeWithOptionalType } from '../typeSystem/base.js'
import type { IfValueSource } from '../typeSystem/logical.js'

export interface FragmentBuilder0<NO_SOURCE extends NSource, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(impl: () => RESULT): () => RESULT
}

export interface FragmentBuilder1<NO_SOURCE extends NSource, A1, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>) => RESULT,
    ): FragmentFunction1<NO_SOURCE, A1, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilder2<NO_SOURCE extends NSource, A1, A2, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>, a2: MapArgumentToValueSource<NO_SOURCE, A2>) => RESULT,
    ): FragmentFunction2<NO_SOURCE, A1, A2, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilder3<NO_SOURCE extends NSource, A1, A2, A3, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>, a2: MapArgumentToValueSource<NO_SOURCE, A2>, a3: MapArgumentToValueSource<NO_SOURCE, A3>) => RESULT,
    ): FragmentFunction3<NO_SOURCE, A1, A2, A3, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilder4<NO_SOURCE extends NSource, A1, A2, A3, A4, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(
        impl: (
            a1: MapArgumentToValueSource<NO_SOURCE, A1>,
            a2: MapArgumentToValueSource<NO_SOURCE, A2>,
            a3: MapArgumentToValueSource<NO_SOURCE, A3>,
            a4: MapArgumentToValueSource<NO_SOURCE, A4>,
        ) => RESULT,
    ): FragmentFunction4<NO_SOURCE, A1, A2, A3, A4, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilder5<NO_SOURCE extends NSource, A1, A2, A3, A4, A5, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(
        impl: (
            a1: MapArgumentToValueSource<NO_SOURCE, A1>,
            a2: MapArgumentToValueSource<NO_SOURCE, A2>,
            a3: MapArgumentToValueSource<NO_SOURCE, A3>,
            a4: MapArgumentToValueSource<NO_SOURCE, A4>,
            a5: MapArgumentToValueSource<NO_SOURCE, A5>,
        ) => RESULT,
    ): FragmentFunction5<NO_SOURCE, A1, A2, A3, A4, A5, RESULT, EXTRA_SOURCE>
}

export interface FragmentFunction1<NO_SOURCE extends NSource, A1, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>>(
        a1: V1,
    ): ResultOfFragmentCall<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1>> | EXTRA_SOURCE,
        RESULT,
        OptionalityOfRequiredArguments<EXTRA_SOURCE, OptionalityOfRequiredArgumentGiven<A1, V1>>
    >
}

export interface FragmentFunction2<NO_SOURCE extends NSource, A1, A2, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>, V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>>(
        a1: V1,
        a2: V2,
    ): ResultOfFragmentCall<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2>> | EXTRA_SOURCE,
        RESULT,
        OptionalityOfRequiredArguments<EXTRA_SOURCE, OptionalityOfRequiredArgumentGiven<A1, V1> | OptionalityOfRequiredArgumentGiven<A2, V2>>
    >
}

export interface FragmentFunction3<NO_SOURCE extends NSource, A1, A2, A3, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
    ): ResultOfFragmentCall<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3>> | EXTRA_SOURCE,
        RESULT,
        OptionalityOfRequiredArguments<
            EXTRA_SOURCE,
            OptionalityOfRequiredArgumentGiven<A1, V1> | OptionalityOfRequiredArgumentGiven<A2, V2> | OptionalityOfRequiredArgumentGiven<A3, V3>
        >
    >
}

export interface FragmentFunction4<NO_SOURCE extends NSource, A1, A2, A3, A4, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
    ): ResultOfFragmentCall<
        | SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4>>
        | EXTRA_SOURCE,
        RESULT,
        OptionalityOfRequiredArguments<
            EXTRA_SOURCE,
            | OptionalityOfRequiredArgumentGiven<A1, V1>
            | OptionalityOfRequiredArgumentGiven<A2, V2>
            | OptionalityOfRequiredArgumentGiven<A3, V3>
            | OptionalityOfRequiredArgumentGiven<A4, V4>
        >
    >
}

export interface FragmentFunction5<NO_SOURCE extends NSource, A1, A2, A3, A4, A5, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
        V5 extends TypeOfArgument<A5> | ArgBaseTypeForFn<A5>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
        a5: V5,
    ): ResultOfFragmentCall<
        | SourceOfFragmentCall<
              NO_SOURCE,
              SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4> | SourceOfArgumentGiven<V5>
          >
        | EXTRA_SOURCE,
        RESULT,
        OptionalityOfRequiredArguments<
            EXTRA_SOURCE,
            | OptionalityOfRequiredArgumentGiven<A1, V1>
            | OptionalityOfRequiredArgumentGiven<A2, V2>
            | OptionalityOfRequiredArgumentGiven<A3, V3>
            | OptionalityOfRequiredArgumentGiven<A4, V4>
            | OptionalityOfRequiredArgumentGiven<A5, V5>
        >
    >
}

export interface FragmentBuilder0IfValue<NO_SOURCE extends NSource, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: () => RESULT,
    ): () => IfValueSource<NO_SOURCE | EXTRA_SOURCE, RESULT[typeof optionalType]>
}

export interface FragmentBuilder1IfValue<NO_SOURCE extends NSource, A1, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: (a1: ArgForBuilderIfValue<NO_SOURCE, A1>) => RESULT,
    ): FragmentFunctionIfValue1<NO_SOURCE, A1, RESULT[typeof optionalType], EXTRA_SOURCE>
}

export interface FragmentBuilder2IfValue<NO_SOURCE extends NSource, A1, A2, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: (a1: ArgForBuilderIfValue<NO_SOURCE, A1>, a2: ArgForBuilderIfValue<NO_SOURCE, A2>) => RESULT,
    ): FragmentFunctionIfValue2<NO_SOURCE, A1, A2, RESULT[typeof optionalType], EXTRA_SOURCE>
}

export interface FragmentBuilder3IfValue<NO_SOURCE extends NSource, A1, A2, A3, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: (a1: ArgForBuilderIfValue<NO_SOURCE, A1>, a2: ArgForBuilderIfValue<NO_SOURCE, A2>, a3: ArgForBuilderIfValue<NO_SOURCE, A3>) => RESULT,
    ): FragmentFunctionIfValue3<NO_SOURCE, A1, A2, A3, RESULT[typeof optionalType], EXTRA_SOURCE>
}

export interface FragmentBuilder4IfValue<NO_SOURCE extends NSource, A1, A2, A3, A4, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: (
            a1: ArgForBuilderIfValue<NO_SOURCE, A1>,
            a2: ArgForBuilderIfValue<NO_SOURCE, A2>,
            a3: ArgForBuilderIfValue<NO_SOURCE, A3>,
            a4: ArgForBuilderIfValue<NO_SOURCE, A4>,
        ) => RESULT,
    ): FragmentFunctionIfValue4<NO_SOURCE, A1, A2, A3, A4, RESULT[typeof optionalType], EXTRA_SOURCE>
}

export interface FragmentBuilder5IfValue<NO_SOURCE extends NSource, A1, A2, A3, A4, A5, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the condition, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends LogicalValueSourceLike<NO_SOURCE | EXTRA_SOURCE, any>>(
        impl: (
            a1: ArgForBuilderIfValue<NO_SOURCE, A1>,
            a2: ArgForBuilderIfValue<NO_SOURCE, A2>,
            a3: ArgForBuilderIfValue<NO_SOURCE, A3>,
            a4: ArgForBuilderIfValue<NO_SOURCE, A4>,
            a5: ArgForBuilderIfValue<NO_SOURCE, A5>,
        ) => RESULT,
    ): FragmentFunctionIfValue5<NO_SOURCE, A1, A2, A3, A4, A5, RESULT[typeof optionalType], EXTRA_SOURCE>
}

export interface FragmentFunctionIfValue1<NO_SOURCE extends NSource, A1, OPTIONAL_TYPE extends OptionalType, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>>(
        a1: V1,
    ): IfValueSource<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1>> | EXTRA_SOURCE,
        CombinedOptionality<OPTIONAL_TYPE, CombinedOptionalityOfUnion<OptionalityOfRequiredArguments<EXTRA_SOURCE, OptionalityOfRequiredArgumentGiven<A1, V1>>>>
    >
}

export interface FragmentFunctionIfValue2<NO_SOURCE extends NSource, A1, A2, OPTIONAL_TYPE extends OptionalType, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>, V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>>(
        a1: V1,
        a2: V2,
    ): IfValueSource<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2>> | EXTRA_SOURCE,
        CombinedOptionality<
            OPTIONAL_TYPE,
            CombinedOptionalityOfUnion<
                OptionalityOfRequiredArguments<EXTRA_SOURCE, OptionalityOfRequiredArgumentGiven<A1, V1> | OptionalityOfRequiredArgumentGiven<A2, V2>>
            >
        >
    >
}

export interface FragmentFunctionIfValue3<NO_SOURCE extends NSource, A1, A2, A3, OPTIONAL_TYPE extends OptionalType, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
    ): IfValueSource<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3>> | EXTRA_SOURCE,
        CombinedOptionality<
            OPTIONAL_TYPE,
            CombinedOptionalityOfUnion<
                OptionalityOfRequiredArguments<
                    EXTRA_SOURCE,
                    OptionalityOfRequiredArgumentGiven<A1, V1> | OptionalityOfRequiredArgumentGiven<A2, V2> | OptionalityOfRequiredArgumentGiven<A3, V3>
                >
            >
        >
    >
}

export interface FragmentFunctionIfValue4<NO_SOURCE extends NSource, A1, A2, A3, A4, OPTIONAL_TYPE extends OptionalType, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
    ): IfValueSource<
        | SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4>>
        | EXTRA_SOURCE,
        CombinedOptionality<
            OPTIONAL_TYPE,
            CombinedOptionalityOfUnion<
                OptionalityOfRequiredArguments<
                    EXTRA_SOURCE,
                    | OptionalityOfRequiredArgumentGiven<A1, V1>
                    | OptionalityOfRequiredArgumentGiven<A2, V2>
                    | OptionalityOfRequiredArgumentGiven<A3, V3>
                    | OptionalityOfRequiredArgumentGiven<A4, V4>
                >
            >
        >
    >
}

export interface FragmentFunctionIfValue5<
    NO_SOURCE extends NSource,
    A1,
    A2,
    A3,
    A4,
    A5,
    OPTIONAL_TYPE extends OptionalType,
    EXTRA_SOURCE extends NSource = never,
> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression)
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
        V5 extends TypeOfArgument<A5> | ArgBaseTypeForFn<A5>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
        a5: V5,
    ): IfValueSource<
        | SourceOfFragmentCall<
              NO_SOURCE,
              SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4> | SourceOfArgumentGiven<V5>
          >
        | EXTRA_SOURCE,
        CombinedOptionality<
            OPTIONAL_TYPE,
            CombinedOptionalityOfUnion<
                OptionalityOfRequiredArguments<
                    EXTRA_SOURCE,
                    | OptionalityOfRequiredArgumentGiven<A1, V1>
                    | OptionalityOfRequiredArgumentGiven<A2, V2>
                    | OptionalityOfRequiredArgumentGiven<A3, V3>
                    | OptionalityOfRequiredArgumentGiven<A4, V4>
                    | OptionalityOfRequiredArgumentGiven<A5, V5>
                >
            >
        >
    >
}

export interface FragmentBuilderMaybeOptional0<NO_SOURCE extends NSource, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends ValueSourceOf<NO_SOURCE | EXTRA_SOURCE>>(impl: () => RESULT): () => RESULT
}

export interface FragmentBuilderMaybeOptional1<NO_SOURCE extends NSource, A1, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends TypedValueSource<NO_SOURCE | EXTRA_SOURCE, any, 'optional'>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>) => RESULT,
    ): FragmentFunctionMaybeOptional1<NO_SOURCE, A1, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilderMaybeOptional2<NO_SOURCE extends NSource, A1, A2, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends TypedValueSource<NO_SOURCE | EXTRA_SOURCE, any, 'optional'>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>, a2: MapArgumentToValueSource<NO_SOURCE, A2>) => RESULT,
    ): FragmentFunctionMaybeOptional2<NO_SOURCE, A1, A2, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilderMaybeOptional3<NO_SOURCE extends NSource, A1, A2, A3, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends TypedValueSource<NO_SOURCE | EXTRA_SOURCE, any, 'optional'>>(
        impl: (a1: MapArgumentToValueSource<NO_SOURCE, A1>, a2: MapArgumentToValueSource<NO_SOURCE, A2>, a3: MapArgumentToValueSource<NO_SOURCE, A3>) => RESULT,
    ): FragmentFunctionMaybeOptional3<NO_SOURCE, A1, A2, A3, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilderMaybeOptional4<NO_SOURCE extends NSource, A1, A2, A3, A4, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends TypedValueSource<NO_SOURCE | EXTRA_SOURCE, any, 'optional'>>(
        impl: (
            a1: MapArgumentToValueSource<NO_SOURCE, A1>,
            a2: MapArgumentToValueSource<NO_SOURCE, A2>,
            a3: MapArgumentToValueSource<NO_SOURCE, A3>,
            a4: MapArgumentToValueSource<NO_SOURCE, A4>,
        ) => RESULT,
    ): FragmentFunctionMaybeOptional4<NO_SOURCE, A1, A2, A3, A4, RESULT, EXTRA_SOURCE>
}

export interface FragmentBuilderMaybeOptional5<NO_SOURCE extends NSource, A1, A2, A3, A4, A5, EXTRA_SOURCE extends NSource = never> {
    /**
     * The SQL of the fragment: `impl` receives the arguments as values of the query and returns the fragment, written
     * with `this.fragmentWithType(...).sql` and a template. It gives the function to call in the queries
     */
    as<RESULT extends TypedValueSource<NO_SOURCE | EXTRA_SOURCE, any, 'optional'>>(
        impl: (
            a1: MapArgumentToValueSource<NO_SOURCE, A1>,
            a2: MapArgumentToValueSource<NO_SOURCE, A2>,
            a3: MapArgumentToValueSource<NO_SOURCE, A3>,
            a4: MapArgumentToValueSource<NO_SOURCE, A4>,
            a5: MapArgumentToValueSource<NO_SOURCE, A5>,
        ) => RESULT,
    ): FragmentFunctionMaybeOptional5<NO_SOURCE, A1, A2, A3, A4, A5, RESULT, EXTRA_SOURCE>
}

export interface FragmentFunctionMaybeOptional1<NO_SOURCE extends NSource, A1, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression). The result is optional when an argument is: an optional value of the query, or a value that is
     * null or undefined
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>>(
        a1: V1,
    ): RemapValueSourceTypeWithOptionalType<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1>> | EXTRA_SOURCE,
        RESULT,
        CombinedOptionalityOfUnion<OptionalityOfArgumentGiven<V1>>
    >
}

export interface FragmentFunctionMaybeOptional2<NO_SOURCE extends NSource, A1, A2, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression). The result is optional when an argument is: an optional value of the query, or a value that is
     * null or undefined
     */
    <V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>, V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>>(
        a1: V1,
        a2: V2,
    ): RemapValueSourceTypeWithOptionalType<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2>> | EXTRA_SOURCE,
        RESULT,
        CombinedOptionalityOfUnion<OptionalityOfArgumentGiven<V1> | OptionalityOfArgumentGiven<V2>>
    >
}

export interface FragmentFunctionMaybeOptional3<NO_SOURCE extends NSource, A1, A2, A3, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression). The result is optional when an argument is: an optional value of the query, or a value that is
     * null or undefined
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
    ): RemapValueSourceTypeWithOptionalType<
        SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3>> | EXTRA_SOURCE,
        RESULT,
        CombinedOptionalityOfUnion<OptionalityOfArgumentGiven<V1> | OptionalityOfArgumentGiven<V2> | OptionalityOfArgumentGiven<V3>>
    >
}

export interface FragmentFunctionMaybeOptional4<NO_SOURCE extends NSource, A1, A2, A3, A4, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression). The result is optional when an argument is: an optional value of the query, or a value that is
     * null or undefined
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
    ): RemapValueSourceTypeWithOptionalType<
        | SourceOfFragmentCall<NO_SOURCE, SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4>>
        | EXTRA_SOURCE,
        RESULT,
        CombinedOptionalityOfUnion<
            OptionalityOfArgumentGiven<V1> | OptionalityOfArgumentGiven<V2> | OptionalityOfArgumentGiven<V3> | OptionalityOfArgumentGiven<V4>
        >
    >
}

export interface FragmentFunctionMaybeOptional5<NO_SOURCE extends NSource, A1, A2, A3, A4, A5, RESULT, EXTRA_SOURCE extends NSource = never> {
    /**
     * The fragment with these arguments, each one a value of its data type, or a value of the query (a column or an
     * expression). The result is optional when an argument is: an optional value of the query, or a value that is
     * null or undefined
     */
    <
        V1 extends TypeOfArgument<A1> | ArgBaseTypeForFn<A1>,
        V2 extends TypeOfArgument<A2> | ArgBaseTypeForFn<A2>,
        V3 extends TypeOfArgument<A3> | ArgBaseTypeForFn<A3>,
        V4 extends TypeOfArgument<A4> | ArgBaseTypeForFn<A4>,
        V5 extends TypeOfArgument<A5> | ArgBaseTypeForFn<A5>,
    >(
        a1: V1,
        a2: V2,
        a3: V3,
        a4: V4,
        a5: V5,
    ): RemapValueSourceTypeWithOptionalType<
        | SourceOfFragmentCall<
              NO_SOURCE,
              SourceOfArgumentGiven<V1> | SourceOfArgumentGiven<V2> | SourceOfArgumentGiven<V3> | SourceOfArgumentGiven<V4> | SourceOfArgumentGiven<V5>
          >
        | EXTRA_SOURCE,
        RESULT,
        CombinedOptionalityOfUnion<
            | OptionalityOfArgumentGiven<V1>
            | OptionalityOfArgumentGiven<V2>
            | OptionalityOfArgumentGiven<V3>
            | OptionalityOfArgumentGiven<V4>
            | OptionalityOfArgumentGiven<V5>
        >
    >
}
