# The cost of the compiler

The types of the library are checked in the project of every user, on every compile and on every keystroke of the
editor: a query that compiles is a valid query with the right result type, and TypeScript pays for that proof. This
document says how the library keeps that work low, how a change is measured, and what a user can do in their project.
It is for whoever maintains the library, a person or an agent; the rules it applies are in
[`CONVENTIONS.md` § 6](./CONVENTIONS.md#6-light-shapes-for-the-compiler) and in
[`CLAUDE.md`, "No recursive types in the library"](../CLAUDE.md#other-library-rules).

Every figure here was taken with `tsc --extendedDiagnostics` and one checker, as `bun run measure:compiler` does (see
[How a change is measured](#how-a-change-is-measured)), and goes with the commit or date it was taken on. The figures
that decide are Types and Instantiations.

## Where the cost is

The library alone is cheap: `src` makes about 0.7 M instantiations. The cost is in the code of the user. A test cell of
the matrix (some 390 test files of queries) plays a large application, and `postgres/newest/pg` makes 1 376 060 types
and 6 848 391 instantiations (84c9529bb). Most of it is the machinery of the value sources: each method of a data type
reads its receiver with `SourceOf<this>` and `OptionalityOf<this>` (close to 600 uses of each), so those readers and
`ValueSource` are the types instantiated most (a trace of `postgres/newest/pg`, December 2026). A technique that
saves 1 % on them saves it in every query of every user.

## NSource and NType: identity is a string

Two pieces of the types carry what TypeScript has to compare, as string literals instead of classes:

- **NSource** (`src/vocabulary/sourceName.ts`): where a value comes from, with its database, as a path that always ends in
  `/`: `` `${DB}table:customer/` ``, `` `${DB}table:customer/alias:c/` ``, `` `${DB}leftJoin-table:customer/` ``,
  `` `${DB}recursive/` ``… Every value source has one in `[source]`, every table, view, values and `with` in
  `[source]` too.
- **NType** (`src/typeSystem/README.md`, ["The NType"](./typeSystem/README.md#the-ntype-the-name-of-a-data-type-for-typescript)):
  the name of a data type, `type:<type name>:<group>:` in `[typeName]` (`type:int:number:`, `type:Money:`), and the
  operand NType in `[operandTypeName]`, the NType itself or the pattern of its group
  (`` `type:${string}:number:` ``).

**A name clash.** `sourceName.ts` exports a type alias called `NType` (`'table' | 'view' | 'values' | 'with' |
'oldValues' | 'valuesForInsert'`): the segment of an NSource that says what the source is. It is not the NType of a data
type, which has no alias of its own: it is the type of the `[typeName]` member. In this document NType always means
the one of the data type.

**What they absorb.** Whether a value belongs to the same connection, whether its source is one of the query and
whether an operand fits are decided by comparing two literals, by prefix where needed (`` `${DB}${any}` ``,
`NWithSameDB<SOURCE>`), never by comparing the class of a table or of a data type. A class of a data type has dozens of
methods whose types are computed over `this`; comparing two of them makes TypeScript instantiate those members.
Comparing two string literals costs almost nothing.

- The database part is not enforced (`NDB = string`): only its prefix is matched.
- The final `/` lets `infer` take the parts out by prefix (`` SOURCE extends `${infer DB}:${infer NAME}/${any}` ``).
- **The payload is not compared.** A gate matches the NType, not the type of the value: two data types of the user
  with the same type name and different payloads are an error of the user, and comparing the payload would cost on
  every operand.

These strings are not an alternative to the light shapes below: they are what the light shapes are made of.

## Light shapes: a position asks only for what it compares

A constraint (`<X extends …>`) or a parameter that receives something of the library never asks for the heavy type
(a value source with its data type and methods, the class of a table, a connection, a query expression, the class of
a data type). It asks for an interface made of `[source]`, `[typeName]` or `[operandTypeName]`, `[optionalType]` and
the mark of its role.

```ts
// the data type given to column, const, fragmentWithType…: its mark, not the methods of NullableType
export interface AnyNullableType extends BaseType<any> { [nullableType]: true }
export abstract class NullableType<VALUE_TYPE> extends ValueSourceBaseType<VALUE_TYPE> {
    declare [nullableType]: true
    …
}
column<TYPE extends AnyNullableType>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): …   // not NullableType<any>

// a connection: only the member that is read
export interface ConnectionLike<DB extends NDB> { [connection]: DB }
```

**When a light shape is created.** When the position would compare a type with methods (above all methods over
`this`, or generic ones); when several classes must go through the same door (a select, a compound select and the query
builder); when the heavy type is invariant in a parameter the position accepts in a range (`DB`, the data type of a
number); when the run-time class is hidden from TypeScript (a table's run-time class reaches TypeScript erased). It is
generic in what must match: the operand NType, not the data type; the NSource, not the class.

**How it is named.** By its role, without an `I` prefix:

| Form | When | Example |
|---|---|---|
| `<Heavy>Like<…>` | the light shape of a heavy type, with the parameters that must be compared, as `PromiseLike` of TypeScript | `ValueSourceLike`, `TableLike`, `ConnectionLike` |
| `Any<X>` | only the mark, no parameters | `AnyValueSource`, `AnyTableOrView`, `AnyNullableType` |
| `<Group>Operand` | an alias of an operand with a fixed NType | `NumberOperand`, `StringOperand`, `LogicalOperand` |

`OperandOfType<NTYPE>` is the operand of any data type with that NType, the one the `<Group>Operand` aliases fix. A
protocol that classes implement is not a light shape and has a plain name. There is one light shape per heavy type: one
that is only extended without adding anything is merged into it, and an empty interface that only extends another is an
alias of it.

**How it is shown to pay.** Measure with the light shape and with the heavy type in its place (or without it):
`src`, one `newest` cell per database and `postgres/types.negative`, before and after, and count the errors that valid
code gets without it. It stays if it saves measurable work, or if valid code stops compiling without it (variance, a
common face of several classes, the hidden run-time class). Otherwise it goes. None is kept just in case: adding one
where it is needed is cheap. The document of its folder says what it lightens (["The gates"](./typeSystem/README.md#the-gates-what-a-position-accepts)).

**What was measured** (84c9529bb, on 480da5c61, one checker). Each row puts the heavy type where the light shape is;
the Δ of instantiations is of `postgres/newest/pg`, "neg" of `postgres/types.negative`, and the errors are those valid
code gets without the light shape, per newest cell:

| Light shape | Δ instantiations | Valid code rejected without it | Verdict |
|---|---|---|---|
| `AnyNullableType` (in the 37 constraints that took `NullableType<any>`) | **−12.72 %** pg, −12.40 % mysql2, −12.17 % mariadb, −12.31 % bun_sqlite, −12.51 % mssql, −12.43 % oracledb; neg **−21.03 %**; memory −7 to −8.6 % | none; a condition is still rejected as the data type of a column | added |
| `ValueSourceLike` / `ValueSourceOfOperandLike` | +44.1 % (neg +91.5 %) | 12–18 errors: the arms of `recursiveUnion` stop matching | stays |
| `LogicalValueSourceLike` | +25.4 % | the library itself: a boolean value source stops being logical | stays |
| `TableLike`, `ViewLike`, `ValuesLike` | +48.8 % | 3 676–5 125 errors: `Values`, customized and aliased tables rejected; and it hides the run-time class | stay |
| `CompoundableSelectLike` | +5.73 % | one in `src` and one per cell | stays |
| `ConnectionLike` | +5.03 % (neg +61.4 %) | 69–75 errors: `DBConnection` doesn't meet the constraint (variance) | stays |
| `ComparableValueSourceLike` | +2.04 % | none | stays |
| `AdditiveValueSourceLike` | +1.58 % | none | stays |
| `ExecutableSelectQueryLike` | +0.33 % | 26–29 errors: several classes must meet it | stays |
| `ExecutableInsertQueryLike`, `…Update…`, `…Delete…` | +0.02 % | none | stay: the common base of the 8 executable interfaces of insert, update and delete |
| `TableOrViewLike`, `WithViewLike`, `TableOrViewAliasLike` | — | no heavy type to put in their place: a `with`, an alias or a customized table has no class | stay |
| `OperandOfType` | +0.58 % | 74–82 errors: it accepts by NType, not by class | stays |
| `NumberOperand`, `StringOperand`, `BooleanOperand` | +0.03 % | none | aliases of `OperandOfType` with a fixed NType, not shapes of their own |
| `IRawFragment` | 0 % | none | merged into `RawFragment` |
| `LogicalOperand` (then an empty interface) | 0 % | none | an alias of `LogicalValueSourceLike<any, any>` |

The reading: the heavy type costs where it is generic and has methods over `this`. A data type that is fixed (the
value source of `StringType`) is instantiated once, so making `StringOperand` heavy costs almost nothing; making the
generic `ValueSourceLike` heavy costs 44 %.

## Numbered levels, not recursion

A type that walks a structure (a projection, a model of the user, a dotted path, the groups of a table) is written as
numbered levels, `X`, `X2` … `X5`, each calling the next, and the last one stops. The table of every walk and what its
last level does is in [complexProjections, "Numbered levels, not recursion"](./complexProjections/README.md#numbered-levels-not-recursion);
the walks over a model of the user in [dynamic/README.md](./dynamic/README.md#numbered-levels-and-a-model-that-refers-to-itself).

```ts
// the shape, simplified: each level calls the next, and the last one stops
type Walk<T>  = { [K in keyof T]: T[K] extends AnyValueSource ? ValueOf<T[K]> : Walk2<T[K]> }
…
type Walk5<T> = { [K in keyof T]: T[K] extends AnyValueSource ? ValueOf<T[K]> : never }
```

**What it avoids.** A recursive type fails on a model that refers to itself (TS2615), which a JSON column typed with a
recursive interface can bring; it explodes on a wide model; and it reaches TS2589. A depth counter is recursion too.

**The cap of 5** is the deepest nesting of a complex projection, and the commitment of the library: a structure that
goes deeper is outside it, and its type goes as far as it can. The cap also bounds the cost: following the groups of a
table placed whole in a projection past the fifth level cost **about +7 % instantiations in every cell** (f73cfe8bc,
`postgres/newest/pg` 7 490 689 → 8 014 155), and was reverted (56c58645e).

**The cap of 10** of the `not`, `and` and `or` of a dynamic filter (`LogicalFilter1` … `LogicalFilter9`, then
`MaxNestingOf10FiltersReached`, which accepts the fields only) is a structure that isn't a projection, with its own
cap; a group starts its count again. A cap of 5, 10 or 15 there differs by 45 types (6572f010e).

**Writing a walk with levels costs little.** `DynamicConditionColumnExtension` in 5 levels: no cost (e3f6a56c9).
`SelectColumnsKinds` in 5 levels: +0.15 % instantiations. Removing every recursion of the dynamic filters and of
`SelectColumnsKinds` together: +0.7 % instantiations and +2.4 % types per cell (6572f010e), almost all of it from one
test whose `Exact` between two aliases became structural (see [`Exact` in the tests](#exact-in-the-tests)).

The self-references that stay (the fluent interfaces that return themselves, shapes filled from bounded types, the
run-time data interfaces) are listed in the rule of `CLAUDE.md`; any other needs the maintainer.

## Cheap checks

**`unknown extends X` before `0 extends (1 & X)`.** A type that must answer something particular for `any` asks the
cheap question first:

```ts
type SourceOf<X> = unknown extends X
    ? (0 extends (1 & X) ? any : never)          // only any and unknown get here
    : X extends { [source]: infer S extends NSource } ? S : never
```

Only `any` and `unknown` pass `unknown extends X`, and it creates no type; `1 & X` creates an intersection for each
`X` it is asked with. `SourceOf`, `OptionalityOf`, `DataTypeOf` and `ValueTypeOf` are asked with every value source:
the order saved **1.85 % of types and instantiations and 1.4 % of memory per cell** (e751e9e06), with identical types.
Where what the rest gives for `unknown` is what it should give for `any`, the first question alone is enough
(`SelectColumnsKinds`). The same order in the types asked less often, `IsColumnsGroupCandidate` (where the first
question alone is enough), `NarrowedToType` and `CompileErrorInThisState`, saved **0.38 % of types, 0.12 % of
instantiations and 0.48 % of memory** in `postgres/newest/pg` (0.47 %, 0.23 % and 0.55 % in `postgres/types.negative`);
in the three members of an insert that ask whether its shape is `any` (`shapedAs`, `defaultValues`, `from`) it saved
nothing, so they ask only `0 extends (1 & SHAPE)`.

**`'any' extends OP`, never `OP extends 'any'`.** A type that computes an optionality detects `any` by comparing it with
a value that can't be one of the options. `OP extends 'any'` with `OP = any` gives the union of every branch, and the
types after it open into every possibility; `'any' extends OP` lets the type give one concrete answer (the most
permissive, `'optional'`, where it merges several).

**Don't repeat a check the next one already makes.** `OptionalPropertiesOf` is evaluated for every key of every
result; dropping a `null | undefined extends` branch that the next branch already covered saved **0.5 % of
instantiations** (e3f6a56c9, `postgres/newest/pg` 7 528 751 → 7 489 580). Not every check that looks repeated is: the
`null extends RESULT` and `undefined extends RESULT` of `TransformOptionalProperties` (resultWithOptionalsAsUndefined.ts)
never match the mapped type it receives, but without them `postgres/types.negative` measured +5.5 % types and +6.3 %
instantiations and `src` +2.1 % and +3.7 %, against −0.36 % instantiations and +0.32 % types in each `newest` cell
(December 2026, one checker): they stay.

**A position asks only for what it compares.** The rule of the light shapes, applied inside a type too: a gate
compares the NType, not the payload; a constraint compares a mark, not the methods. A conditional that reads one member
asks for a shape with that member alone: `X extends ValueSourceOfOptionality<infer O>`, not
`X extends TypedValueSource<any, any, infer O>`, when only the optionality is read (the rules of a projection, the
groups of columns, `asLeftJoin`, `asWithView`, `compound`); `[SHAPE] extends [AnyResolvedShape]`, the mark alone, not
`ResolvedShape<any>`, to ask whether an insert or update has a shape. They accept and reject the same values, and
saved 0.73 % of types and 1.05 % of instantiations in `src`, 0.13 % and 0.12 % in each `newest` cell and 0.45 % and
0.59 % in `postgres/types.negative` (on 29505b510, one checker).
The five `SHAPE extends ResolvedShape<any> ? … : …` of `tables/tableOrViewTypes.ts` (the columns and keys of an insert
or update with or without a shape) stay as they are: with `AnyResolvedShape` there, each `newest` cell measured +169
types and +793 instantiations, `src` +216 and +954 and `postgres/types.negative` +214 and +948, against −1 705 and
−4 719 in `conformance` alone (on a3ea492d6, one checker).

**`any` as the return of a signature matched only for its parameters.** A conditional that infers the parameters of
a method by matching its signatures (`METHOD extends { (value: infer A1): any; … }`, `METHOD extends () => any`, in
`FilterOf` of `dynamic/condition.ts`) keeps `any` as their return: with `unknown`, the compiler relates the return of
every method it matches to it, and `any` it doesn't. Measured +0.24 % types and +0.32 % instantiations in every
`newest` cell with `unknown` (ff4ab9902), for the same filters.

## Less branching

Each level of a walk is one mapped type that goes to the next level, not an intersection of several mapped types each
going there; and a conditional that would be passed in place as a type argument
(`SHAPE extends ResolvedShape<any> ? SHAPE : TABLE`) goes into a named alias. Both cut how many types TypeScript opens
when it compares two results. Precedent: the input types of the groups of a table (8de2a6cbd); before it, an `Exact`
between two query expressions went past the limit of the compiler, and the test had weakened its assertion to compare
the keys; after it, the assertion is strict again.

A method whose public signatures are overloads with explicit return types has an implementation signature that
returns `unknown` (`column`, `optionalColumn`, `primaryKey`… of `Table`, `View` and `Values`, `const` and `optionalConst` of
the connection): a typed return there reaches TS2589, and `unknown` computes nothing. The comment on each says so. The
implementation signatures of the other overloaded methods take and return `unknown` too (only the overloads are seen by
who calls), or the type the body needs; a body that passes its value on to another overloaded method keeps `any` there,
because a union of the types of the overloads matches none of them.

## Variance

When TypeScript compares two instantiations of the same generic interface or alias, it compares their type arguments
by the variance it measured for each parameter, not their structure. That is fast, and it decides two things here.

**Be generic in what must match.** `ValueSourceOfOperandLike<SOURCE, OPERAND_NTYPE, OPTIONAL>` is generic in the operand
NType, not in the data type: generic in `TYPE`, `IntType` and `DoubleType` would be different inputs although both give
the same operand, and the arms of a compound select (a `union`, a recursive `with`) would stop matching (the 12–18
errors of the table above). `ConnectionLike<DB>` reads only `[connection]`; `AbstractConnection` is invariant in `DB`, and
in its place the connection class of the user doesn't meet `Table`'s constraint (69–75 errors).

**Avoid the shortcut where it is wrong.** The mark that compares the columns of the arms of a compound select,
`[compoundableColumns]`, is written as a mapped type in place, `{ [K in keyof ColumnsForCompound<any, C>]:
ColumnsForCompound<any, C>[K] }`, not as the alias `ColumnsForCompound<any, C>`: two instantiations of the alias were
compared by variance and took an arm with an extra column as compatible. The mapped type forces the comparison of the
properties, which costs more and is right ([expressions/README.md](./expressions/README.md)).

**The top of a function parameter is `never`.** A type that accepts any function, whatever its parameters, writes them
as a rest of `never`: `(...args: never) => unknown`, `abstract new (...args: never) => object`. A parameter is
contravariant, so a function of any parameters is assignable to one that takes `never`, while `unknown` accepts only a
function that takes anything, and `any` accepts it by not comparing. `DynamicConditionRule<never>` in the conditional
that finds the rules of an extension of a dynamic condition and the function of `IsColumnsGroupCandidate` are written so; measured, they cost nothing more
than `any`. Not in a constraint that gives its type to a function the user writes in place: `DynamicConditionExtension`,
the constraint of the extension of `dynamicConditionFor`, keeps `DynamicConditionRule<any>`, because a rule written
there without a type for its parameter takes it from the constraint, and `never` would make it `never` (its value in
`withValues` would then accept nothing).

That is the one place of a parameter `never`: the rest of the top type of a function or a constructor (`...args:
never`) in a constraint, a conditional or an alias, which only compares (a call signature of a type literal there too:
`(...args: never): infer R`); and a signature that gives `never`, which can't be called. A rest of `never[]` takes no
argument of its own, so a parameter that receives any constructor is written with it, as `rootHiddenFromTypeScript`
(`nodes/impl.ts`) does: `root: abstract new (...args: never[]) => object`. One parameter `never` that isn't the rest
(`(rule: never) => R`), an alias of `never` (`type N = never`) as the type of a parameter, an array of `never` that
isn't the rest and a tuple with a `never` are each a parameter nothing can be passed to. A function,
a method or an implementation of overloads that is called never declares a parameter `never`, nor a function type
`(fragment: never) => …` for what it receives: nothing can be passed to it but through a cast, so it hides one (an
implementation of overloads takes `unknown`). `as never` is not a way to cross either, also through an alias of
`never` and inside a bridge: `never` is assignable to every type, the cast of `as any` under another name. The lint checks both (`ts-sql-query/never-only-as-empty`,
`ts-sql-query/casts-only-in-bridges`).

**No `in`/`out` annotations.** An annotation makes TypeScript take the declared variance of a parameter instead of
measuring it, so a wrong one changes which instantiations are assignable to each other; the compound select above shows
how easily a comparison by variance accepts what it shouldn't. Annotations were ruled out for that risk, without a
measurement. To see what measuring variance costs, a trace shows it as `getVariancesWorker`
events.

## Overloads or unions

Merging overloads into one signature with a union was measured and dropped (e751e9e06): the 50 pairs of `string` /
`Error` overloads (`allowWhen`, `disallowWhen`…) as one signature saved 0.07 % of instantiations; the overloads of
`oldValues` (4) and `valuesForInsert` (5), one per database, as a union `OfDB<'a' | 'b'>`, saved 0.18 %. Both change the
hover and the text of the error for almost nothing, so the overloads stay. Also measured and dropped:
`this[typeof source]` instead of `SourceOf<this>` (+0.85 % types in the cells: it changes the shape of the classes).

The function of a fragment built with arguments (`FragmentFunctionN`, `FragmentFunctionIfValueN`,
`FragmentFunctionMaybeOptionalN`) had one overload per combination of a value or a value of the query in each argument,
2^N (32 for five). One signature with a type parameter per argument replaced them (measured on 057adcd85 with the
pinning tests of `test/runners/general/FragmentFunctionInference.test.ts`): −5.2 % types, −4.9 % instantiations and
−3 % memory in the `newest` cells of PostgreSQL, MySQL, MariaDB, SQL Server and Oracle, −0.9 % / −0.6 % in the SQLite
one, −1.8 % / −1.4 % in `postgres/types.negative`, −2.2 % / −1.1 % in `src`; the check time didn't move. A trace had
bounded the declarations at 1.2 % of the types; the saving is larger because each call tried the overloads one after
another. Here it pays, unlike the merges above, because the hover and the errors improve too: an error names the argument
that is wrong and what it accepts, instead of "No overload matches this call" and the first argument of the last
overload ([expressions, "The fragments"](./expressions/README.md#the-fragments-and-default)).

An argument typed `any` of `FragmentFunctionN` and `FragmentFunctionIfValueN` infers neither the source (`S`) nor the
optionality (`O`) of its type parameters, so a required argument given one gives `'required'`: the user declared the
argument, and `any` is their giving up of the check. What answering `'optional'` instead costs, as an operation of the
library with an `any` operand answers, measured against the signature that doesn't (with `--checkers 1`, on 0eda2ccf3
and later):

| Design | Types | Instantiations |
|---|---|---|
| The whole argument as its type parameter (`V`), as `FragmentFunctionMaybeOptionalN` | +3.4 % | +4.4 % |
| `S` and `O`, plus a type parameter `V` per argument that only an `any` infers (a symbol no value has), and the optionality `0 extends V1 \| V2 ? … : O1 \| O2` | +2.5 % | +2.9 % |
| The same `V`, and the optionality `O1 \| O2 \| <'optional' when V1 is any> \| …` | +0.2 % | +0.2 % |

The figures are of the `newest` cells of PostgreSQL, MySQL, MariaDB, SQL Server and Oracle; SQLite, `src`,
`postgres/types.negative` and the `runners` program move +0.2 % or less with the last one. The whole argument
instantiates the signature for each type given, a literal included. The conditional over all the `O`s and `V`s is a
different type for each combination of the `O`s, so each call computes it again; a union member that depends only on
the argument and its `V` is the same type, `never`, in every call without `any`, computed once per argument of the
fragment. The extra `V` also adds its symbol to the types an error on a wrong argument lists.

## Interface or intersection alias

The belief that an `interface` is cheaper than an alias of an intersection doesn't hold here. Rewriting
`OperandOfType`, `ValueSourceOfOperandLike` and `LogicalValueSourceLike` as aliases of intersections with the same content
gave −0.1 % instantiations, −1.7 % types and −2.9 % memory; the same with `TableLike`, `ViewLike`… gave +0.3 % instantiations
and −0.3 % types (measured on 7595f3460). They stay interfaces because an interface shows up by its name in the hover
and in an error, while an alias of an intersection may show up expanded. Turning them into aliases for those 3 % of
memory would first need a comparison of the errors and hovers it gives.

## `Exact` in the tests

`Exact<A, B>` (`test/lib/assertType.ts`) is the trick of the two generic functions: it forces a comparison by identity
at every depth. It is what makes a test of types trustworthy, and it is the most expensive thing in a cell. In a trace
of `postgres/newest/pg` (December 2026), the check took ~6.2 s, ~5.3 s of them in `test/db` and 0.68 s in `src`; the
files that cost most were `types.public-surface` (626 ms), `select.value-source.equality-comparison-by-type` (367 ms),
`dynamic-condition.equivalence` (185 ms), `insert.shaped.set-when-helpers` (183 ms) and `select.column-factory-matrix`
(176 ms). One single expression took 472 ms:

```ts
assertType<Exact<root.DynamicConditionForModel<{ id: number }>, DynamicConditionForModel<{ id: number }>>>()
```

Two instantiations written apart, of a large type, have to be built whole and compared by structure. This cost is
ours, not the user's, but it moves the figures: a test added between two measurements adds its own types.

- **A TS2589 on an `Exact` means too much branching: reduce it, never weaken the assertion** (the rule of `CLAUDE.md`;
  precedent in [Less branching](#less-branching)).
- Assert on the result of a call (`assertType<Exact<typeof result, …>>()`), not on `ReturnType` of an overloaded
  method, which gives only its last overload.

## How a change is measured

```bash
bun run measure:compiler --save-baseline          # on the tree without the change
bun run measure:compiler                          # with the change: the Δ % per program
bun run measure:compiler postgres/types.negative  # only the programs named
bun run measure:compiler --trace postgres/newest/pg
```

The commands, the options and the output are in [`test/CLI.md` § Measuring the cost of the compiler](../test/CLI.md#measuring-the-cost-of-the-compiler).
It is a heavy job: alone, never next to another `tsc`, a test run, the audit, the index or the bench.

**What it measures.** Without coordinates: `src`, one `newest` cell per database and `postgres/types.negative`.
`src` alone says little; the cells are where the user's cost shows, and `types.negative` often reacts more than a cell
(`ConnectionLike` made heavy: +5 % in a cell, +61 % there).

**Which figures to read.**

- **Types and Instantiations** decide: with one checker (`--checkers 1`) they are exact and repeat run after run.
  With several checkers the count depends on how the files fall among them and moves by tens of percent.
- **Memory used** follows them and moves little; worth quoting.
- **Check time** is noise of about ±3 %: don't read a smaller difference, and never compare times of a traced run.
- **Errors**: a change of the library's types that makes valid code fail is not a cost to measure but a break.

**The trace.** `--trace <coord>` runs one program with `--generateTrace` and lists the declarations with the most
types. `types_0.json` has every type the checker built, with its `symbolName` and `firstDeclaration`; `trace.json`,
opened in Perfetto, shows the long `checkSourceFile`, `checkExpression` and `structuredTypeRelatedTo` slices with
their file and position, and `getVariancesWorker` for the variance. A trace answers "where does it go" after the
figures have said "how much".

**When a change needs measuring.** Always before and after:

- a change of the public types, or of the types that walk projections (`complexProjections/`, the result types of a
  select);
- creating, removing or reshaping a light shape, or changing a constraint from a mark to a class or back;
- a new conditional type, overload or `this`-typed member in the methods of the data types (they are instantiated for
  every value source);
- a change of a numbered walk (a level more, a branch more per level).

A change that touches only run-time code doesn't need it (the bench measures that). The figures before and after go in
the commit message.

## Proving that a change of types is invisible to the user

A change made to save the compiler work must not change what compiles nor the types the user sees:

1. Every test of types untouched and green: `bun run validate:tests` complete, the `types.negative` cells (no
   `@ts-expect-error` that stops failing) and every `Exact`.
2. Where a type was rewritten, a strict `Same<>` between the old and the new definition over `any`, `unknown`, `never`,
   unions, value sources, data types and plain objects.
3. The diff of the built `.d.ts`: only the types that were meant to change.
4. No SQL snapshot moves: a change of types moves none; if one moves, the change touched the run time.
5. For a type that walks a model or an object: a model that refers to itself and one nested deeper than 5 levels.
6. When the change rejects something on purpose (a mark that a condition lacks), a negative test that fails without the
   mark, and a look at the text of the error.

## For the users of the library

What a project that uses ts-sql-query can do about the time its compile takes:

- **`skipLibCheck`** is a standard option of TypeScript that skips checking the declaration files (`.d.ts`), those of
  the dependencies included, this library's among them. The declarations of ts-sql-query compile with
  `skipLibCheck: false` too, so the option is a choice of the project, not a need of the library. We haven't measured
  what it saves.
- **A model that refers to itself works.** The types that walk a model (`DeepPickPaths`, `OrderByForModel`,
  `DynamicDefinitionForModel`) go 5 levels deep and stop, so a model like
  `interface Node { name: string; parent?: Node }`, or a JSON column typed with a recursive interface, compiles. A
  projection nests up to 5 levels; the `and`, `or` and `not` of a dynamic filter nest 10 filters deep. Past that the types don't follow, by design.
- **One copy of the package per program.** Two copies of ts-sql-query (two versions, or one installed twice) are
  different types for TypeScript and don't fit together
  ([CONVENTIONS.md § 8](./CONVENTIONS.md#8-one-copy-of-the-package-per-program)).
- **Measure your own project** with the standard options of `tsc`: `--extendedDiagnostics` prints Types,
  Instantiations, memory and times; `--generateTrace <dir>` writes the trace described above. Compare with one checker
  when the compiler offers several.
