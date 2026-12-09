# The type system of the value sources

This folder types the value sources of the library: what a column, a constant, a function or an expression is for
TypeScript, which methods it has, what each method gives, and which operands each position accepts. The data type of a
value source is a class: the library has one for each of its types (`IntType`, `StringType`, ...), and a user makes a
data type of their own by extending a family (`IntegersType<Cents, 'Cents'>`). The folder also holds the one module
through which the rest of the library builds and recognises the value sources at run time.

Read this before changing anything here. The code is the reference; this file says why it is shaped the way it is.

## A value source is its data type plus where it is

```ts
type ValueSource<SOURCE, TYPE, OPTIONAL_TYPE> = TYPE & ValueSourceOfType<SOURCE, TYPE, OPTIONAL_TYPE>
```

- `TYPE` is the instance type of a data type class (`IntType`, `StringType`, `MoneyType`). It
  carries the methods, the type of the value (`[valueType]`), the NType (`[typeName]`) and the operand NType
  (`[operandTypeName]`).
- `ValueSourceOfType` adds what places the value in a query: its source (`[source]`, an `NSource`), its optionality
  (`[optionalType]`: `required`, `requiredOutsideRow` for a value outside the row of a left join,
  `requiredInOptionalObject`, `originallyRequired` for a required column reached with a left join, or `optional`; see
  `OptionalType` in [`valueSource.ts`](./valueSource.ts) and
  [complexProjections, "The model"](../complexProjections/README.md#the-model)) and a back reference to its
  data type (`[valueSourceType]`). It extends `TypedValueSource` of
  [`valueSource.ts`](./valueSource.ts), the base every value source has whatever its data type.
- The readers `SourceOf<X>`, `OptionalityOf<X>`, `DataTypeOf<X>` and `ValueTypeOf<X>` of [`base.ts`](./base.ts) take those axes
  out of a value source. Each answers `any` for `any`: a conditional type over `any` gives the union of its branches,
  so without that an argument of type `any` would give a source `string` and an optionality that is the union of all
  of them, and stop fitting anywhere.
- A type that detects `any` asks `unknown extends X` first, and `0 extends (1 & X)` only inside it:
  `unknown extends X ? (0 extends (1 & X) ? <for any> : <what the rest gives for unknown>) : <the rest>`. Only `any`
  and `unknown` pass the first question, and it creates no type; `1 & X` creates an intersection for each object `X`
  it is asked with, and these readers are asked with every value source (the figure is in
  [`COMPILER.md`](../COMPILER.md#cheap-checks)). Where the rest gives for `unknown` what it gives for `any`, the first question alone
  is enough (`SelectColumnsKinds` of `src/expressions/select.ts`).
- The types that compute an optionality detect `any` by comparing it with a value that can't be one of the options:
  `'any' extends OP ? <answer> : ...`, never `OP extends 'any'`, which for `any` gives the union of every branch. The
  answer is concrete, so the types after it don't open into every possibility, and it may differ per place. A type that
  makes one optionality of several (`CombinedOptionality`, `MergeRequired` in [`valueSource.ts`](./valueSource.ts))
  answers the most permissive one, `'optional'`.

A **condition** (`IfValueSource`, `AlwaysIfValueSource`, in [`logical.ts`](./logical.ts)) is its data type plus
`ConditionOfType`: it has a source and an optionality but **is not a value source** (no `[valueSource]` mark, which exists only in the types). It
can't be a column or be projected, and it has a value a boolean doesn't have, the neutral (no condition).

## The classes

```
BaseType<VALUE_TYPE>                         the NType, the operand NType, the type of the value, static type and sqlDataType, the conversions
├── ValueSourceBaseType<VALUE_TYPE>          isConstValue, getConstValue, allowWhen, disallowWhen, is   (valueSourceBase.ts)
│   ├── NullableType<VALUE_TYPE>             isNull, valueWhenNull, asOptional, onlyWhenOrNull, ...
│   │   └── EqualableType<V, NAME>           equals, is, in, inN, ... (and their *IfValue forms)     ← user: compared for equality
│   │       ├── BooleanType                  negate, and, or, onlyWhen, ...                          (logical.ts)
│   │       ├── EnumType<V, NAME>            the enumerations                                        ← user (enum.ts)
│   │       ├── DurationsType<V, NAME>       add, subtract, total, the fields, ...: DurationType (durations.ts)  ← user: as a Temporal.Duration
│   │       ├── PlainMonthDaysType<V, NAME>  the day of a month, without order: PlainMonthDayType (plainYearMonths.ts)  ← user: as a Temporal.PlainMonthDay
│   │       └── ComparableType<V, NAME>      lessThan, between, ...                                  ← user: with an order
│   │           ├── StringsType<V>           StringType (not extended by the user)
│   │           ├── UuidsType<V, NAME>       UuidType                                                ← user: sent and read as a uuid
│   │           ├── LocalDatesType / LocalTimesType / LocalDateTimesType<V, NAME> and their leaves   ← user: as a date, a time, both, in a Date
│   │           ├── PlainDatesType / PlainTimesType / PlainDateTimesType<V, NAME> and their leaves (plainDates.ts)  ← user: as a Temporal value without zone
│   │           ├── PlainYearMonthsType<V, NAME> PlainYearMonthType (plainYearMonths.ts)            ← user: as a Temporal.PlainYearMonth
│   │           ├── InstantsType<V, NAME>    InstantType (instants.ts)                               ← user: as a Temporal.Instant
│   │           ├── ZonedDateTimesType<V, NAME>  ZonedDateTimeType (zonedDateTimes.ts)               ← user: as a Temporal.ZonedDateTime
│   │           └── ArithmeticType<V, NAME>  the numbers (numeric.ts)
│   │               ├── NumberType           the group number: IntType, DoubleType (number.ts)
│   │               └── AdditiveType<V, NAME>        abs, sign, minValue, maxValue, add, subtract, modulo   ← user: converts nothing
│   │                   ├── ScaledBigIntsType<V, NAME>   ceil, floor, round, roundn; what can't be exact gives a double: ScaledBigIntType<SCALE> (scaledBigInts.ts)  ← user: as a bigint with its scale
│   │                   └── MultipliableType<V, NAME>    multiply                                    ← user: converts nothing
│   │                       ├── IntegersType<V, NAME>    BigintType (bigint.ts)                      ← user: as an int
│   │                       ├── DecimalsType<V, NAME>    ceil, floor, round, roundn; what can't be exact gives a double: StringDecimalType (decimals.ts)  ← user: as its text
│   │                       │   └── DnumDecimalsType<V, NAME>  DnumDecimalType (decimals.ts)         ← user: as a dnum
│   │                       └── DivisibleType<V, NAME>   divide                                      ← user: converts nothing
│   │                           └── RealsType<V, NAME>   ceil, floor, round, roundn, the floating point functions, of its data type  ← user: as a double
│   └── AggregatedArraysType<V>              useEmptyArrayForNoValue, ...: AggregatedArrayType, AggregatedArrayProjectableAsNullableType
└── IfType, AlwaysIfType                    the conditions                                          (logical.ts)
```

A data type of the user extends the family of what its values can do, with its type name in the generic and, by
convention, in its static `type`: `class MoneyType extends AdditiveType<Money, 'Money'> { static override readonly type
= 'Money' }`. The family gives it its methods, its SQL data type (`IntegersType` an int of 4 bytes, `DecimalsType` an
exact number, as `ScaledBigIntsType`, `RealsType` a double, `UuidsType`, the dates, the times (a month of a year and
a day of a month are kept as a date) and the durations theirs; the others none) and how the connection converts
its values (the family it extends, by `instanceof`, in `familyQuestions.ts`; an integer is a `number` when the SQL
data type of its class fits in one, up to 6 bytes or 15 digits, and a `bigint` otherwise: what its values are says how
they are kept in JavaScript, so a class of the user says 8 bytes to have a `bigint`). Outside the group number, a data type
works only with itself: what it takes and what it gives is its data type (the exceptions: `sign` gives an int, an
exact decimal gives a double for what can't be exact, and the number of decimals of `roundn` is a number).

A data type of the user for a specific use (a column) is made by its family with `of`, without declaring a class:
`IntegersType.of<Units, 'Units'>('Units')`. `EqualableType.of` implements it for every family
([`dataTypeOfName.ts`](./dataTypeOfName.ts)): it makes a subclass of the family it's called on with the type name and
the statics the family gives for its options (`[ofStatics]`: the values of `EnumType`, the SQL data type of the scale
of `ScaledBigIntsType`), once for each type name, kept on the family under a symbol, so a data type for a specific
use written in several places is one; another call with the same type name and other options is an error. Each family declares its
own `of` for TypeScript (`declare static readonly of`), with what it takes and the data type it gives. A class of the
library extends a family through `<Family>WithoutOf` (`EqualableTypeWithoutOf`, ...), the same class typed without its
`of` (`WithoutOf` of [`dataTypeOfName.ts`](./dataTypeOfName.ts)): so the `of` of a family doesn't have to accept what
the `of` of the family it extends accepts (any value, or no scale), and a data type of the library has no `of` at all
(`IntType.of` is "Property 'of' does not exist"). A class of the user extends the family itself and inherits its `of`,
typed as the one of the family, so at run time it gives the data type of the family: `PriceType.of('Other')` is
`DnumDecimalsType.of('Other')`, with or without a type name of its own. `of` finds the family in the static `[ofFamily]`
(`dataTypeOfName.ts`): each family declares it with itself as its value, a class of the user inherits the one of the
family it extends, and a data type of the library and a class `of` makes declare it `undefined`, which `of` rejects with
`INVALID_CONFIGURATION`. The one other `of` is `ScaledBigIntType.of(scale)`: the
data type of the library of a scale (type name `'ScaledBigInt<2>'`), made once for each scale in
[`scaledBigInts.ts`](./scaledBigInts.ts).

A method that applies to several data types is declared once, in the class they share. The methods are `this`
relative, so a method of a base gives back the data type of the value source it is called on:

```ts
abstract asOptional(): ValueSource<SourceOf<this>, DataTypeOf<this>, 'optional'>
abstract equals<VALUE extends OperandOf<this>>(value: VALUE):
    ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
```

An operand of the data type of the value source is `OperandOf<this>` (`OperandOfTypeLike<this[typeof operandTypeName]>`),
the public type a class of the user writes its methods with: the library's own classes use it too. It asks only for the
operand NType, so inside the class `this`, which TypeScript sees there as the data type without the source and the
optionality of a value source, is an operand of its own methods (`this.minValue(this)`).

**A family is named in plural, its data types in singular.** A class in plural is a family: the base that its data
types extend, which has their shared methods and no type of its own (`UuidsType` for `UuidType`; `LocalDatesType` for
`LocalDateType`; `DecimalsType` for `StringDecimalType` and for any other exact decimal, of the user or of a library). A class in singular is a data type with a value: a built-in one (`UuidType`, `IntType`)
or one of the user. A file in plural has a family and the built-in data types of it (`uuids.ts`, `localDates.ts`,
`decimals.ts`); a file in singular has one data type, a group or the tiers (`enum.ts`; `bigint.ts`; `number.ts`, the
group number; `logical.ts`, the group logical: the boolean and the conditions; `numeric.ts`, `comparable.ts`, ...). A
new group of data types (the spatial ones, the decimals of a library) starts with its family in plural, so the data
types of the user and the ones that come later extend it.

Each method declares the data type **the runtime gives** for its result (read it in the body of the method before
declaring it): a getter of a date gives `IntType`, `asString()` of a uuid gives `StringType`, `length()` gives
`IntType`. A subclass can't change the type of a result its base declares (TS2416); when a family needs a different
result, the base declares it through a type that asks the data type, like `CoalesceTypeOf` below.

## What exists for TypeScript, and what at run time

- **The types** are the classes of this folder: TypeScript knows from them what a value source can do, and each class
  has the bodies of the methods it declares. They are `abstract` for TypeScript, and only two kinds of methods stay
  `abstract`: those of `ValueSourceBaseType` (`isConstValue`, `allowWhen`, ...), which `ValueSourceRoot` has, and those
  of the conditions (`IfType`, `AlwaysIfType`), which are never created: a condition is a `BooleanType` at run time
  (a `BooleanConditionType`), which has them.
- **A value source is an instance of the class of its data type**: `column('price', MoneyType)` is a `MoneyType`,
  `int.add(0.5)` a `DoubleType`, a comparison a `BooleanType` (a condition too). The library creates it with
  `new typeClass(...)` (the `abstract` is only for TypeScript). The run time knows a data type by its class: what a
  value is, by the SQL data type of the class (below), and how the connection converts it, by the family the class
  extends (`instanceof`, in [`familyQuestions.ts`](./familyQuestions.ts)).
  **Nothing at run time reads the NType** below: it exists only for TypeScript.
- **The conversions of the values of a data type** are statics of its class, with the names and parameters of a type
  adapter (`transformValueFromDB`, `transformValueToDB`, `transformPlaceholder`, `transformProjection`), in `BaseType`:
  by default they call `next`, and a class overrides the ones it needs. They are a step of the chain of a conversion,
  after the type adapter of the value and before the connection (`NextTypeAdapter`, in
  `src/sqlBuilders/TypeAdapterContextImpl.ts`). Every method of a type adapter is optional: where the adapter of the
  value, or the one of a requested type, doesn't have one, `NextTypeAdapter` goes on to the next step without calling
  anything, so an adapter that only says its `sqlDataType`, or only converts in one direction, has no method that only
  calls `next`. A class converts its values as another type by requesting it: an integer read as a bigint says
  `context.setRequestedType('bigint')` in `transformValueFromDB` and `transformValueToDB`, and, so that the query
  runner reads it without loss when the SQL doesn't change, its SQL data type with `context.setRequestedSqlDataType(...)`
  in `transformProjection` (whose requested type counts only when it changes the SQL). The statics of the class always exist (`BaseType` declares them). Its static `sqlDataType` is the type in the database of its values when
  the column doesn't say a more precise one: the SQL builders, the query runners and the connections decide by it
  what the value is (`sqlFamilyOf`, `temporalFieldsOf`, `isExactDecimalSql`, ... of
  [`sqlFamilyQuestions.ts`](./sqlFamilyQuestions.ts)); how a database that emulates a type keeps it is the strategy of the connection.
  The conversions of the connections follow the family of the class (`familyQuestions.ts`), and the SQL builders
  and some query runners ask it too where the SQL data type doesn't tell the values apart: an instant and a
  zonedDateTime are both a timestamp, a Temporal value and a `Date` share the SQL data types of the dates and times,
  and a month of a year is kept as a date. A few other places ask by the family where the SQL data type would answer
  the same (`isIntClass` of an operand of the epoch, `isDoubleClass` of a column of a result of mysql2).
- **What every value source has at run time** (its fields, its node, `isConstValue`, `allowWhen`, ...) is
  `ValueSourceRoot`, in [`src/nodes/`](../nodes/README.md). `BaseType` extends it through a cast that TypeScript doesn't
  see (`ValueSourceRoot as unknown as abstract new () => object`), so the types and the `.d.ts` are only those of the
  classes. A method doesn't read those fields: it passes `this` to the functions of the nodes, which take it as its data
  type (`AnyType`) and read the fields with `asNodeValueSource` (see the README of the nodes).
- A method gives a value source of the same data type with `typeClassOf(this)` (or `sameTypeClassOf(this)` when the
  result keeps the SQL of the receiver): the class of its data type, without the subclass that carries a type adapter.
  A base can't import at run time the data types that extend it (see below): it asks the registry of the data types
  for them when the method is called (`conditionDataType()`, the boolean of a condition its comparisons
  give; `registeredDataType('int')` for `sign`; `registeredDataType('double')` for `valueWhenNull` of an int with a
  double). A class that extends a base, also one of the user, needs nothing more.
  A family that can import a data type imports it (`StringsType` the `IntType` of `length`).
- A data type can say, in `static [computedType]`, the class a value computed from it gets, when it is not its own:
  the text of a uuid (`UuidTextType`, [`uuidText.ts`](./uuidText.ts), only for the run time: TypeScript sees a
  `StringType`) is still the uuid in SQL, and the SQL builder converts it where it meets another text. A method gives
  a computed value the class `typeClassOf` says (`concat`, `valueWhenNull` or `max` of the text of a uuid give a
  text), and a value source that keeps the SQL of another one (`allowWhen`, `asOptional`, a column of a `with`, a
  select used as a value) its very class (`sameTypeClassOf`). The boolean of a condition is the other one
  (`BooleanConditionType`, in [`logical.ts`](./logical.ts)): a comparison, `and`, `or`, `negate`, `exists`, a fragment of
  a boolean and the neutral are conditions in SQL, which a database without a boolean value writes as they are where a
  condition goes and turns into a value elsewhere (`isCondition`); it has the methods only the conditions have
  (`trueWhenNoValue`, ...), so no boolean value has them. A projected column (of a `with`, of a compound select, a
  select used as a value) has the data type the select projects: the text of a uuid is still the uuid, the boolean
  of a condition is a value (`projectedTypeClassOf`). The SQL builders ask for them with the questions
  `isUuidTextClass` of [`familyQuestions.ts`](./familyQuestions.ts) and `isCondition` of
  [`nodeQuestions.ts`](../nodes/nodeQuestions.ts) (it also asks the node: a reference to a column of a select is
  written as a value), never with `instanceof`.
- A value source has two axes apart: its data type (its class) and its **node**: how it is written and what it
  reaches in the tree (a constant, a function of a value source, a fragment, a column, an aggregate, ...). The nodes are
  in [`src/nodes/`](../nodes/README.md), which explains them; a method of a class creates its result with the function of
  a node, passing `this` and the class of the result, which says its type adapter (`operation1(this, 'add', value,
  computedTypeClassOf(this))`, `operation0(this, 'length', IntType)`; see "The type adapter of a
  result" in the README of the nodes).
- Outside the classes, the value sources are created with the creation of their node, imported from its file of
  `src/nodes/`, and recognised with [`nodeQuestions.ts`](../nodes/nodeQuestions.ts) (`is*`); the doors to the nodes
  are listed in the README of the nodes. The creations called from outside the nodes return `any`, because the
  runtime is not typed by the data type: the code that calls them declares what it creates. They receive the class of
  the data type: a method that takes a data type turns a name of a built-in one into its class once, with
  `dataTypeClassFrom` of [`dataTypeClasses.ts`](./dataTypeClasses.ts), and a value source of the data type of another
  one takes its class (`typeClassOf`). `dataTypeClasses.ts` also gives the class a value given to an operation is sent
  with (see "The class of a value given to an operation"). Among the classes, only `NullableType` imports it, for the
  methods a data type of the user writes its own methods with (`fragmentWithType`, `const`, `optionalConst`).

## The NType and the gates

### The NType: the name of a data type for TypeScript

Every data type class declares its NType in `[typeName]`:

```
type:<type name>:<group>:
```

It always ends with `:`. The first segment is the type name; the second one exists only for the data types that work
together, their group:

| Data type | NType |
|---|---|
| `string`, `uuid`, `bigint`, `stringDecimal`, `localDate`, ... | `type:string:`, `type:uuid:`, ... |
| `int`, `double` (group `number`) | `type:int:number:`, `type:double:number:` |
| boolean, the `if` and `alwaysIf` conditions (group `logical`) | `type:boolean:logical:`, `type:if:logical:`, `type:alwaysIf:logical:` |
| a data type of the user `'Money'`, of any family | `type:Money:` |
| the aggregated arrays | `type:aggregatedArray:` |

A family that the user extends builds it from the type name in its generic (`` `type:${TYPE_NAME}:` ``): a class of the
user declares nothing of it, and a built-in data type of a family gets it the same way (`BigintType extends
IntegersType<bigint, 'bigint'>` is `type:bigint:`); only the data types of a group and `StringType` declare their own.
What a data type can do is said by its methods, not by its NType: two data types of the user with the same type name
are one for TypeScript, whatever their family, an error of the user.

### The gates: what a position accepts

An input position never takes a full value source: it takes a light interface with only what has to match (why, and
what each one saves, measured: [`COMPILER.md`](../COMPILER.md#light-shapes-a-position-asks-only-for-what-it-compares)).

| Gate | Accepts |
|---|---|
| `OperandOfType<OPERAND_NTYPE>` | a value source whose NType matches (the operand of `equals`, `add`, ...) |
| `OperandOf<DATA_TYPE>` = `OperandOfTypeLike<DATA_TYPE[operandTypeName]>` | anything with the operand NType of the data type, also `this` in its class (the operand of `equals`, `add`, ... of a family) |
| `ValueSourceLike<SOURCE, TYPE, OPTIONAL_TYPE>` = `ValueSourceOfOperandLike<SOURCE, TYPE[operandTypeName], OPTIONAL_TYPE>` | a value source of the data type, with a source and an optionality |
| `NumberOperand`, `StringOperand`, `BooleanOperand` | an int or double, a text, a boolean value |
| `LogicalValueSourceLike<S, O>`, `LogicalOperand` (= `LogicalValueSourceLike<any, any>`) | a boolean or a condition (`and`, `or`) |
| `ComparableValueSourceLike<S>` | a value source of any data type with an order (`max`, `min`) |
| `AdditiveValueSourceLike<S>` | a value source of any number that works only with itself (`sum`, `average`) |
| `IntegerValueSourceLike<S>` | a value source of an integer (an int, a bigint, an integer of the user) that is never null (`limit`, `offset`): the mark `[integerValueSource]` of `IntType` and `IntegersType`, which share no class nor NType |
| `ConstIntegerValueSourceLike<S>` | the same, given with `const` (`limit`, `offset` on MySQL and MariaDB, which take there only a number or a parameter): the mark `[sourceKind]: 'const'` that `const` and `optionalConst` add to the value source they return (`ConstValueSource`), as a column carries `[sourceKind]: 'column'`; an operation or a subquery builds a value source without it |
| `AnyNullableType` (on a data type, not a value source) | a data type whose value can be null, not a condition (`column`, `const`, `fragmentWithType`, `sequence`, ...): the mark `[nullableType]` of `NullableType`, not its methods |

- **The operand NType** (`[operandTypeName]`) is the NType itself, or the pattern of the group for a number
  (`` `type:${string}:number:` ``). It is what makes an `int` accept a `double` without any special rule.
- **The payload is not compared**: a gate matches the NType, not the type of the value. Two data types of the user with the
  same type name and different payloads are a user error; comparing the payload would cost the compiler on every
  operand.
- **`ValueSourceLike` is generic in the operand NType, not in the data type.** TypeScript compares two instances of the
  same generic interface by the variance of its type arguments, not by their content: an interface generic in `TYPE`
  would see `IntType` and `NumberType` as different inputs even though both give the same operand NType, and the arms
  of a compound select (`union`, a recursive `with`) would stop matching.

## Naming a data type

### By its class

The methods that take a data type (`column`, `const`, `arg`, `fragmentWithType`, `executeFunction`, `sequence`, ...) have
one overload that takes a `TypeClass<TYPE>`, for any class with a type name of its own: a built-in one (`IntType`) or one
of the user. It gives `ValueSource<SOURCE, TYPE, OPTIONAL_TYPE>`. A class without a type name of its
own (a group such as `NumberType`, or a family such as `IntegersType`) is rejected when compiling: its NType has no
literal type name (`TypeNameOf`), and `TypeClass` then requires a `name` it can't have. `TypeClass` has no `is`:
TypeScript infers the data type from `prototype`, and a generic `is` there would make the inference fail.

The static `type` is the type name the run time knows a data type by (the messages of the errors, the registry of the
data types, the context of a query): a class of the user says it by convention, the one of its NType; when it
doesn't, `BaseType` gives the name of the class (a getter, which the subclass that carries a type adapter answers with
the class of its data type).

### By its name

[`dataTypeNames.ts`](./dataTypeNames.ts) has the public interface `DataTypes`, from each type name to its data type: the
built-in ones (`'int'`, `'string'`, ...) and the ones the user declares there with a module augmentation, after
registering their class. From it come the type of the value of a name (`DataTypeValueOfName`), its value source, what a
position that takes it accepts and its fragment expression. The methods that take a data type by its name (`column`,
`const`, `arg`, `fragmentWithType`, `executeFunction`, `sequence`, `setRequestedType`, a column of a dynamic condition,
...) have one generic overload over these maps, so a name the user declares works in all of them. A union of names
(`t: 'int' | 'string'`) compiles and gives a union of value sources, on purpose: at run time the value is one of
them, so a union in gives a union out. That is why they are maps: written directly, the union would go inside one
value source (the comment of `dataTypeNames.ts`).

### The registry

**The registry of the data types** ([`dataTypeRegistry.ts`](./dataTypeRegistry.ts)) has the class of each data type
by its type name: the built-in ones and the ones the user registers with the public `registerDataType(MoneyType)`,
which takes the class's own `static type` (a class without one, which has only the name of its class, is an error)
and needs the name declared in the public interface `DataTypes` (`dataTypeNames.ts`) for TypeScript. A type name is
registered once: the same class again does nothing, another class is an error (also with a name of a pattern of the
library, `'ScaledBigInt<2>'`), and a name nobody registered is `UNKNOWN_DATA_TYPE`. Nothing registers on its own: two
classes with the same type name are only a problem for the user who registers them. `condition` (the boolean of a
condition, only for the run time) is kept apart (`conditionDataType`), so it is no type name. The registry imports no
class. It is filled by [`registerDataTypes.ts`](./registerDataTypes.ts), **the only module of the library with side
effects**: it registers the data types of the library by their type names, as `registerDataType` does, and the scaled
bigints of every scale by the pattern of their names (`'ScaledBigInt<2>'` is `ScaledBigIntType.of(2)`, made when it is
first asked for), and gives `familyQuestions.ts` the class of each family (`registerFamilyClasses`); it is declared in `sideEffects` of `package.json`, and the modules a user always starts from import
it (`AbstractConnection`, `Table`, `View` and `Values`). The user's own
registration is a call in the user's code, not a side effect of the library.

## The numbers

`int` and `double` are the numbers of JavaScript and work together, in the group `number`: an `int` position takes a
`double` and an operation of both gives a `double`. The rule is `PromotedNumberType<RECEIVER, OPERAND>` in
[`number.ts`](./number.ts): a `double` if any of them is a `double`, an `int` if both are, and `NumberType` (the data
type of both) when one of them can be either. A number given as a value (`intColumn.add(1)`) gives `NumberType`:
`1` and `0.5` are both `number` for TypeScript, and the runtime decides with the value (`Number.isInteger`).
`valueWhenNull` widens the same way: `NullableType` declares its result as `CoalesceTypeOf<this, OPERAND>` (`OPERAND` is
`'value'` for a JavaScript value), which promotes like `PromotedNumberType` for a number of the group and is the data
type of the value source for any other. `NumberType` is closed: a class may extend `IntType` or `DoubleType` to add
methods, and it is still an int or a double.

This alternation exists only because JavaScript has one `number` for both, and only in `NumberType`: no other data
type mixes two types, and none is planned to. An integer of the user (`IntegersType`) or a real of the user
(`RealsType`) doesn't promote to a double nor take one: mixing data types gets complicated fast, more so with branded
and opaque types, and a user who wants it writes the methods with the types they want in their own class. What
`NumberType` does is not offered outside it.

The other numbers (`bigint`, `stringDecimal`, the ones of the user) work only with themselves, and each level of the
classes adds what its numbers can do: an integer and an exact decimal have no `divide`, which wouldn't give an exact
value; only the numbers with decimals are rounded (`ceil`, `floor`, `round`, `roundn`); an
exact decimal gives a `double` for the computations that can't be exact. `sum` and `average` take any of them, by the
mark of `AdditiveType` (`AdditiveValueSourceLike`).

## The class of a value given to an operation

A value given to an operation is sent with the class of the data type of the operation, with its type adapter (a value
compared with a column takes the SQL data type of the column), unless the data type says another class for that value,
in two statics of its class (keyed by the symbols `valueOperandClass` and `arithmeticOperandClass`), which give
`undefined` when the value is of the data type:

| Position | Static | Who says another class |
|---|---|---|
| a value of the data type (`equals`, `in`, `between`, `valueWhenNull`, `nullIfValue`, ...) | `[valueOperandClass]` | `IntType`: a fraction (in a list or in the bounds of `between`, any of them) is a double |
| a number given to an arithmetic operation (`add`, `minValue`, `power`, the decimals of `roundn`, ...) | `[arithmeticOperandClass]` | `NumberType`: an integer is an int, a fraction a double, a `bigint` a bigint; `DecimalsType` and `ScaledBigIntsType`: a number of JavaScript is an int or a double |

The SQL builder asks them through `valueOperandClassOf` and `arithmeticOperandClassOf` of
[`dataTypeClasses.ts`](./dataTypeClasses.ts) and never decides a class itself; it writes the type of the parameter
(`forceTypeCast`, which only PostgreSQL acts on) when the data type of the operation is an integer and the value is sent
as a floating point number, a question of their SQL data types.

## The operations that disappear without a value (`*IfValue`)

An `*IfValue` method gives an operation that disappears when its operand is not a value. Whether it is a value is
decided when the SQL is written, by `sqlBuilder.isValue`: `null`, `undefined`, an empty array, and `''` when the
connection doesn't allow empty strings (`allowEmptyString`, which only the connection knows), are not values. Without a
value the operation becomes one of two things:

| Without a value it is | Methods | SQL with a value / without |
|---|---|---|
| the **neutral**: no condition | `equalsIfValue`, `inIfValue`, `containsIfValue`, ... | `name = $1` / nothing |
| its **receiver**, without the operation | `concatIfValue`, `replaceAllIfValue`, ... | `name \|\| $1` / `name` |

The neutral is also a value source of its own (`noValueBoolean()`, `onlyWhen(false)`, the start of a dynamic boolean
expression): a boolean recognised by its node, never by its type. The neutral is a value added to a boolean, not a
boolean of its own: it keeps the optionality of the boolean it stands for, so `onlyWhen(false)`, `ignoreWhen(true)` or
an `*IfValue` without a value keep the optionality of their receiver. Only a start stands for no boolean yet:
`noValueBoolean()` is `'required'`, which leaves the optionality of the first boolean composed with it as it is. The SQL
written never decides it: the neutral writes nothing, and two roads to it write the same nothing.

Two rules hold them:

- **The neutral is written as an empty SQL** (`''`). Whoever composes conditions skips an empty side: `and` and `or`
  give the other side, a `where` or a `having` with nothing is not written. A new place that composes conditions must
  do the same.
- **Without a value, an operation reaches only what it writes**: the neutral reaches nothing (its receiver must not
  make a table of an optional join required, nor add a `with`), the receiver reaches what the receiver reaches.

The node of each of these operations, in [`src/nodes/ifValue.ts`](../nodes/ifValue.ts), extends the node of the
operation it applies when there is a value (`SqlOperation1BaseNode`, the `in`, the operation of two operands): each of
its methods asks for the value once, as `toSql` does, and without one gives what the neutral or the receiver gives. It
keeps the fields of its operation (`operation`, `receiver`, `value`), so what reads them (the flattening of a `concat`)
sees the same thing with or without `IfValue`.

## The type guard: `is`

Each data type of a value source has a static `is(value)`, a type guard that takes a value source: whether it is of that
data type, keeping what is known of it (`NarrowedToType` of [`valueSourceBase.ts`](./valueSourceBase.ts)). Of a union
of value sources, it leaves the ones of the data type or of one that extends it, as they are; a value source of a data
type it extends (a `NumberType` asked with `IntType.is`) becomes one of the data type asked, with its source and its
optionality; `any` gives the value source of the data type of any source and optionality. A value that may not be a
value source is asked with `instanceof`, which gives only the class. It is declared once, in `ValueSourceBaseType`,
with a `this` parameter, so the class it is called on gives the guarded type. A class that extends another answers by
inheritance: `NumberType.is` says yes to an int and to a double, `IntegersType.is` to a bigint and to any integer of the
user, `MoneyType.is` only to its own.

At run time it is `instanceof` the class: a value source is an instance of the class of its data type (or of the
subclass that carries its type adapter). What only TypeScript tells apart, `is` can't: a condition is a boolean at run
time, so the condition classes have no `is` (they don't extend `ValueSourceBaseType`) and `BooleanType.is` says yes to
a condition, also to the neutral (no condition, recognised by its node).

## The methods a data type of the user writes

A class of the user adds methods to its data type with what `NullableType` gives it, `protected`, so only the class and
the classes that extend it see them: `fragmentWithType(type, required, adapter?)`, the SQL of a fragment whose values
can be `this` (the value source the method is called on) and any value source, and `const` / `optionalConst`, a value
given to the method as a parameter. They are the methods of the same names of the connection, without its source: the
result has the source of what the fragment embeds, the one of the column the method is called on when it embeds `this`.
The fragment is a `DataTypeFragmentExpression` ([`fragments.ts`](./fragments.ts)), not the `FragmentExpression` of the
connection: inside the class, `this` is not a value source yet (it has no source until the method is called on a
column), so a value is taken whole and its source read afterwards (`SourceOf<V1>`); inferring a source from `this`
would fix it to what the class declares, and makes TypeScript read the members of the class while they are computed.
The types to write the signatures of such methods (`ValueSource`, `SourceOf`, `OptionalityOf`, `DataTypeOf`,
`CombinedOptionality`, `OperandOf`) are exported by the package; a method can also be exposed to a dynamic filter
([`filterOperations.ts`](./filterOperations.ts)).

## The imports between the files

**No class extends a class of a module that imports its module back; for the types anything goes.** A class that
extends one not yet evaluated throws a `ReferenceError`, and whether it is evaluated depends on which module the program
loads first: an entry point of the package can work and a deep import (`ts-sql-query/__UNSUPPORTED__/...`) not.
`test/runners/general/ModuleLoadOrder.test.ts` reads the imports at run time of every module of `src/` and fails on such
a class. An `import type` is erased from the JavaScript, so the types name the data types directly: the comparisons of
`NullableType` and `EqualableType` give a `BooleanType` (an `EqualableType`) with `import type { BooleanType } from
'./logical.js'`, `AdditiveType.sign()` gives an `IntType`, and `CoalesceTypeOf` asks whether the data type is a
`NumberType`. At run time a base, and a module the classes import, never imports a data type that extends one of them:
it asks the registry for the classes it needs (above; the nodes ask it for the boolean and the condition). That is
why the numbers are in several files: the bases ([`numeric.ts`](./numeric.ts)), the numbers of JavaScript
([`number.ts`](./number.ts): int and double, the group number; [`bigint.ts`](./bigint.ts), which `asBigint` of a number
gives), the exact decimals ([`decimals.ts`](./decimals.ts)), and the SQL data types of the numbers
([`numericSqlDataTypes.ts`](./numericSqlDataTypes.ts)), apart so the bases give them without importing the classes that
extend them.

## The files

| File | What it has |
|---|---|
| [`base.ts`](./base.ts) | `BaseType`, the root of every data type (the NType, `static type`, `static sqlDataType`, the conversions); `ValueSource` and what a value source adds to its data type; the readers (`SourceOf`, `OptionalityOf`, `DataTypeOf`, `ValueTypeOf`); the gates (`OperandOfType`, `ValueSourceLike`, ...); `RemapValueSourceType` and its forms, the same data type with another source (a column of an alias, a `with`, a left join) |
| [`valueSourceBase.ts`](./valueSourceBase.ts) | `ValueSourceBaseType`: what every value source has (`isConstValue`, `allowWhen`, ...) and the type guard `is` |
| [`nullable.ts`](./nullable.ts) | `NullableType`, the root of the data types whose value can be null: `isNull`, `valueWhenNull` (`CoalesceTypeOf`), `asOptional`, ...; and `fragmentWithType`, `const` and `optionalConst`, with which a class of the user writes its own methods |
| [`equalable.ts`](./equalable.ts) | `EqualableType`: equality, `is`, `in` and their `*IfValue` forms |
| [`comparable.ts`](./comparable.ts) | `ComparableType`: the order (`lessThan`, `between`, ...) |
| [`enum.ts`](./enum.ts) | `EnumType`, the enumerations |
| [`logical.ts`](./logical.ts) | the group logical: `BooleanType`, `BooleanConditionType` (the boolean of a condition) and the conditions (`IfType`, `AlwaysIfType`) |
| [`numeric.ts`](./numeric.ts) | the families of the numbers: `ArithmeticType`, `AdditiveType`, `MultipliableType`, `IntegersType`, `DivisibleType`, `RealsType` |
| [`number.ts`](./number.ts) | the group number: `NumberType`, `IntType`, `DoubleType`, and `PromotedNumberType` |
| [`bigint.ts`](./bigint.ts) | `BigintType` |
| [`decimals.ts`](./decimals.ts) | the exact decimals: `DecimalsType` and `StringDecimalType` (sent and read as text), `DnumDecimalsType` and `DnumDecimalType` (delivered as a dnum) |
| [`scaledBigInts.ts`](./scaledBigInts.ts) | `ScaledBigIntsType` and `ScaledBigIntType`, the exact decimals kept as a `bigint` with their scale in the type (`ScaledBigInt<2>`), and `scaledBigInt`, which makes one |
| [`numericSqlDataTypes.ts`](./numericSqlDataTypes.ts) | the SQL data types of the numbers, apart so the bases give them without importing the classes that extend them |
| [`strings.ts`](./strings.ts) | `StringsType` and `StringType`: the comparisons and functions of a text |
| [`uuids.ts`](./uuids.ts) | `UuidsType` and `UuidType`, with the operations of a text on the text of a uuid |
| [`uuidText.ts`](./uuidText.ts) | `UuidTextType`, the text of a uuid, only for the run time |
| [`localDates.ts`](./localDates.ts) | the families and the data types of the dates, the times and both, whose values are a `Date` |
| [`plainDates.ts`](./plainDates.ts) | the families and the data types of the dates, the times and both whose values are Temporal values without zone (`plainDate`, `plainTime`, `plainDateTime`) |
| [`plainYearMonths.ts`](./plainYearMonths.ts) | the families and the data types of a month of a year and of a day of a month, whose values are a `Temporal.PlainYearMonth` and a `Temporal.PlainMonthDay` (`plainYearMonth`, `plainMonthDay`) |
| [`dateTimeSqlDataTypes.ts`](./dateTimeSqlDataTypes.ts) | the SQL data types of the dates and times without a zone, shared by the data types with a `Date` and those of Temporal, apart so their modules give them without importing each other |
| [`durations.ts`](./durations.ts) | the family and the data type of an amount of time, whose value is a `Temporal.Duration` (`duration`) |
| [`instants.ts`](./instants.ts) | the family and the data type of an exact moment, whose value is a `Temporal.Instant` (`instant`) |
| [`zonedDateTimes.ts`](./zonedDateTimes.ts) | the family and the data type of an exact moment in a time zone, whose value is a `Temporal.ZonedDateTime` (`zonedDateTime`) |
| [`aggregatedArrays.ts`](./aggregatedArrays.ts) | `AggregatedArraysType` and its two data types, the arrays an aggregate as array gives |
| [`valueSource.ts`](./valueSource.ts) | what every value source has whatever its data type: the optionality (`OptionalType`, `CombinedOptionality`, `mergeOptional`, ...), `AnyValueSource`, `TypedValueSource`, `ValueSourceOfOptionality` (only the optionality, for a type that reads nothing else), the types of the value of a result (`ValueSourceValueType*`), the executable queries, and `IntOfQuery`, an int of the query given as a field of a Temporal operation |
| [`sqlFamilyQuestions.ts`](./sqlFamilyQuestions.ts) | the questions about the SQL data type of a class (`sqlFamilyOf`, `isExactDecimalSql`, ...), by which the run time decides what a value is, and the same questions of a value source, which the SQL builders ask (`isBooleanValueSource`, `isLocalDateTimeValueSource`, ...) |
| [`familyQuestions.ts`](./familyQuestions.ts) | the questions about the family of a class (`isIntClass`, ...): the conversions of the connections, and what the SQL data type doesn't tell apart (an instant and a zonedDateTime, ...) |
| [`dataTypeClass.ts`](./dataTypeClass.ts) | `DataTypeClass`, the public type of what a type adapter reads of the class of a data type: its type name and its SQL data type, the statics of `BaseType`; `DataTypeConversions`, the conversions among those statics, which the context of the type adapters reads with `conversionsOf` |
| [`dataTypeClasses.ts`](./dataTypeClasses.ts) | the class of a data type given by its name (`dataTypeClassFrom`), the class of a projected column (`projectedTypeClassOf`), and the class a value given to an operation is sent with |
| [`dataTypeNames.ts`](./dataTypeNames.ts) | `DataTypes`, `DataTypeName` and the maps of each type name (see above) |
| [`dataTypeOfName.ts`](./dataTypeOfName.ts) | `of` of the families: the data type of a type name made on a family, once for each type name |
| [`dataTypeRegistry.ts`](./dataTypeRegistry.ts) | the registry of the data types and `registerDataType` |
| [`registerDataTypes.ts`](./registerDataTypes.ts) | the registration of the data types of the library, the only module with side effects |
| [`arguments.ts`](./arguments.ts) | `Argument`, the argument of a fragment built with arguments, and the helpers that type the fragment and its function (`MapArgumentToValueSource`, `ArgForFn`, ...) |
| [`fragments.ts`](./fragments.ts) | `FragmentExpression`, the SQL of a fragment of the connection, and `DataTypeFragmentExpression`, the one of a method of a class of a data type; the builders of fragments with arguments are in `src/expressions/fragment.ts` |
| `temporalOptions/` | the options of the methods of the Temporal data types, read as Temporal reads them, so a query computes what Temporal computes: [`durationTotal.ts`](./temporalOptions/durationTotal.ts) (`total` of a duration), [`plainTemporalDifference.ts`](./temporalOptions/plainTemporalDifference.ts) (`until` and `since` of a value without zone), [`plainTemporalRounding.ts`](./temporalOptions/plainTemporalRounding.ts) (`round` of a value without zone), [`plainTemporalFields.ts`](./temporalOptions/plainTemporalFields.ts) (the fields of `with` of a value without zone, also fields of the query), [`instantOptions.ts`](./temporalOptions/instantOptions.ts) (`until`, `since` and `round` of an instant), [`zonedOptions.ts`](./temporalOptions/zonedOptions.ts) (how a wall clock computed from a zoned date and time goes back to an instant: `disambiguation`, `offset`), [`temporalOptionText.ts`](./temporalOptions/temporalOptionText.ts) (an option given as text, read with ToString as Temporal reads it). The SQL builders read them; a new option is read in its module as Temporal reads it, and has its test in `test/runners/general/` |
| [`filterOperations.ts`](./filterOperations.ts) | `filterOperation` and `exposeFilterOperations`: how a class says which of its methods a dynamic filter can call. `FilterOf` (in `src/dynamic/condition.ts`) reads the names from the instance and the value of each from the parameter of its method, and `DynamicConditionBuilder` asks the class at run time |

## Checking a change

- `test/runners/general/DataTypeOperations.test.ts` asserts with the compiler, family by family, the operands accepted
  and rejected and the data type and optionality of the results. Add a case there for any rule you add or change: an
  `assertType<Exact<typeof result, ...>>()` on the result of a call (not `ReturnType` of an overloaded method, which
  measures only its last overload), and a `@ts-expect-error` for what must be rejected. `bun run validate:tests runners`
  checks it, and `bun run tests runners/general/DataTypeOperations.test.ts` runs it.
- The other tests of the data types, in the same folder: `DataTypeClasses.test.ts` (the type guard `is` and a class
  given where a data type goes), `DataTypeFamilies.test.ts` (a data type of the user is sent and read as its family),
  `DataTypeRegistry.test.ts` (`registerDataType` and a type name declared in `DataTypes`), `DataTypeSqlDataType.test.ts`
  (the static `sqlDataType` of a class), `DataTypeConversions.test.ts` (the conversions of the statics of a class),
  `AdapterPropagation.test.ts` (what a computed value keeps of the type adapter of its column) and
  `ModuleLoadOrder.test.ts` (see "The imports between the files").
- Then the test matrix: `bun run validate:tests` (the test scope compiles against these types; start with one cell,
  `bun run validate:tests postgres/newest/pg`) and `bun run tests`. A change of the types moves no SQL snapshot: if one
  moves, the change touched the runtime.
- Measure the compiler before and after a change that adds conditional types or overloads, or that touches a gate:
  `bun run measure:compiler` (what to read and when, in [`COMPILER.md`](../COMPILER.md#how-a-change-is-measured)).
- No recursive types (the rule of `CLAUDE.md`): the types here walk nothing; keep it so.

## Adding a data type

1. Its class in the file of its family (a family in plural, see above), extending the family of what its values can
   do with its type name (`extends IntegersType<bigint, 'bigint'>`, which gives its NType), its `static type`, its
   `static sqlDataType` when it isn't the one of its family (the type in the database of its values, by which the query
   runners send and read them), and its own methods with the result types the runtime gives.
2. A built-in one: its entry in `DataTypes` of `dataTypeNames.ts`, and its registration in `registerDataTypes.ts`.
3. Its question in `familyQuestions.ts`, if the connection converts it in its own way. A question doesn't walk the
   prototypes on each call: the first time a class is asked, `computeFamilies` checks once which families it extends
   (`extendsClass`) and keeps them as the bits of a number on the class itself, under a hidden symbol together with the
   class they were computed for (a subclass inherits the statics of the class it extends, so it must not take its
   parent's); a frozen class computes them on each call. A new family needs its constant (a bit: a number holds 31,
   25 are used), its class in `FamilyClasses` and in the call of `registerFamilyClasses` in `registerDataTypes.ts`, its
   line in `computeFamilies`, and its question with `isOf(typeClass, ITS_BIT)`; without its line in `computeFamilies`
   the question answers no for every class. `familyQuestions.ts` imports no class: the classes of the data types ask
   their questions (the int and the double of the group number, `isIntTypeClass` and `isDoubleTypeClass`), so the
   module of a class can import it without a cycle, and the registry gives it the classes of the families. Asking `prototype instanceof` on each call was a third of
   the time to build a query on Node (V8 makes it slow over many classes), which is why it is done once.
4. Its cases in `test/runners/general/DataTypeOperations.test.ts` (operands and results) and, when its class converts
   its values, in `DataTypeConversions.test.ts`; then its tests in the matrix.

A family of Temporal values offers what Temporal offers. Each method starts from its Temporal signature and semantics,
with all its options (`largestUnit`, `smallestUnit`, `roundingIncrement`, every `roundingMode`), so a user follows
Temporal's model in a query without thinking of the database; drop only what no database can do, and say why. What goes
beyond it is the user's, with SQL fragments.

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- `BaseType` (`ValueSourceRuntime`) and `EqualableType.of` (`dataTypeOfName.ts`) extend classes TypeScript knows only as `DataTypeClass` or a family; `familyQuestions.ts` compares a class with an abstract constructor; `exposeFilterOperations` reads the filter operations of a family through its `[filterOperation]` function; the zoned `withPlainTime` calls `startOfDay`, whose `this` is restricted to the databases with the rules of the zones; `asAlwaysIfValueSource` retypes a condition; `getValueSourceOfObject` reads a property of a table by name.
