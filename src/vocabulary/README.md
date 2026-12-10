# The vocabulary of the types

This folder has the types every layer speaks: where a value comes from for TypeScript (the `N*` names), the keys of
the marks of the types, the members that are a compile error with a message, and the helpers over the type of an
object. They aren't utilities of one layer: they are the vocabulary of the types the user sees, at the bottom of the
order of the layers ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)), so any folder imports
them. It is a folder of types only: nothing in it exists at run time, and it is imported with `import type`.
Read the [README of `src/`](../README.md) for the place of each layer.

## The files

| File | What it has | Who reads it |
|---|---|---|
| [`sourceName.ts`](./sourceName.ts) | The `N*` names: the string types that say for TypeScript where a value comes from (`NSource`, `NDB`, `NTable`, `NAlias`, `NAsLeftJoin`, `NAggregate`, …) and the types that read them back (`NGetDBFrom`, `NGetDBTypeFrom`, `NGetNameFrom`) | the type system, the connections, the complex projections, the expressions, the tables |
| [`marks.ts`](./marks.ts) | The `unique symbol` keys of the marks of the types (`source`, `sourceKind`, `queryState`, `valueSource`, `connection`, `valueType`, `optionalType`, …), declared without a value | almost every folder |
| [`sources.ts`](./sources.ts) | `HasSource`, what has a source for TypeScript (a value source, a table, the old values, ...), and the constraints of a source of a database (`OfDB`) or of the same database as another (`OfSameDB`, `SameDB`) | the expressions, the tables, the type system, the connections |
| [`compileErrors.ts`](./compileErrors.ts) | `CompileError<MESSAGE>`: the type of a member that is a compile error with a message; `NotOnThisDatabase`, `NeedsWhere`, `NeedsRequiredColumns` | `Table`, the expressions |
| [`temporalTypes.ts`](./temporalTypes.ts) | The types of Temporal as the library names them, taken from the global object so a declaration never names `Temporal` (`TemporalPlainDate`, `TemporalDuration`, …, and the options and fields of their methods) | the type system, the values, the connections, the query runners |
| [`objectTypes.ts`](./objectTypes.ts) | `Expand`, `UsableKeyOf`, `RequiredKeys`, `MandatoryPropertiesOf`, `OptionalPropertiesOf`, and the values that a walk over a model by dotted path doesn't enter (`TerminalValue` and its parts) | the complex projections, the expressions, `src/dynamic/`, `src/extras/` |

## The `N*` names

A value source, a table and a view carry their origin in `[source]`, a string type built with the templates of
[`sourceName.ts`](./sourceName.ts). Every name starts with the database (`postgreSql:`) and the name of the connection,
and ends in `/`, so a prefix match infers its parts: `NTable<DB, 'customer'>` is `` `${DB}table:customer/` ``, an
alias adds `alias:<name>/`, a left join turns `table:` into `leftJoin-table:` (`NAsLeftJoin`). The header of the file
lists every form. The type system reads them to check that two values come from the same connection
(`NWithSameDB`, `OfSameDB`), that a value is in a source of the query, that an aggregate isn't nested where the
database doesn't allow it (`NNotNestedAggregate`), and to tell the database for a message (`NGetDBTypeFrom`).
`NDB` and `NSource` are `string`: the database is not enforced where it would slow TypeScript down. How the type
system uses the source is in the [README of the type system](../typeSystem/README.md).

## A constant

A value that reads no table or view has the source `NNoTableOrViewRequired` (`` `${DB}noTableOrViewRequired/` ``), and,
when it is also the same in every row of the query, that source with the modifier `constant/`: `NConstant`
(`` `${DB}noTableOrViewRequired/constant/` ``). A constant is `const`, `optionalConst`, `true()`, `false()`, `pi()`,
the current date and time, `duration` and `instantFrom…` given values, and a fragment whose `${}` are all constants or
that has none. Without the modifier are `random()`, the values of a sequence and a select used as a value
(`NWithoutConstant` takes the modifier out of its source).

An operation gives the union of the sources of its operands, and so does a fragment: its source is the union of the
sources of what it receives in `${}`; its text doesn't count (a fragment is what the user declares). A value of
JavaScript adds nothing. A value is a constant when every member of its source is `noTableOrViewRequired/constant/`
(`NIsConstant`): `const(1).add(const(2))` is one, `const(1).add(tCompany.id)` and `const(1).add(random())` aren't
(the union keeps `noTableOrViewRequired/` beside the constant). An aggregate carries `aggregate/`.

What recognises a value of no table by its pattern (`NAnyNoTableOrViewRequired`, `` `${string}/noTableOrViewRequired/${string}` ``)
recognises a constant too, because the modifier follows the same segment. What accepts a value of no table by
assignability lists both literals with one helper, `NNoTableOrViewRequiredOrConstant<DB>` (`NNoTableOrViewRequiredFrom`
of a source): the source the query starts from (`NoTableOrViewRequired`), the dynamic conditions of the connection
(`dynamicBooleanExpressionUsing`, `noValueBoolean`), the body of a fragment built with `buildFragmentWithArgs`, the
parameters of a procedure. A pattern there would show in the hovers and cost a comparison with a template on every
check. A constant adds nothing to a group by or an order by: those positions reject it
([expressions, "A constant in the group by or the order by"](../expressions/README.md#a-constant-in-the-group-by-or-the-order-by)),
and the names of the columns of the select a group by takes leave the constants out.

## The marks of the types

[`marks.ts`](./marks.ts) declares the keys with `export declare const x: unique symbol`: they are only types. An
interface or a class declares `[source]: SOURCE` or `declare [sourceKind]: 'table'`, and no object has that property at
run time. They are imported with `import type`; an import of a value would fail when the module is loaded, so a mark
can't be read by mistake. Users read the marks in the errors of the compiler, so each has one role and a name that says
it: `[sourceKind]` says what a source is (`'table'`, `'view'`, `'values'`, `'with'`, `'column'`, `'default'`, …),
`[queryState]` the state of a statement (`'ExecutableSelectQuery'`, `'InsertQueryNotReady'`, …), and `[valueSource]`
and `[tableOrView]` that it is one (`Property '[valueSource]' is missing in type …`), and `[madeByTheLibrary]` that
only the library makes the object: the contexts it gives the user (of a query, of its parameters and columns, of the
type adapters), which an object literal or a class of the user can't be. A key that the code reads at run
time is a real `Symbol`, declared in the module of the protocol that reads it ([`src/CONVENTIONS.md`
§4](../CONVENTIONS.md#4-marks-and-symbols)): the statics of the classes of the data types (`computedType` in
`nodes/dataTypeClassOf.ts`, `unadaptedClass` in `nodes/adaptedTypeClass.ts`, `valueOperandClass` and
`arithmeticOperandClass` in `typeSystem/dataTypeClasses.ts`, `ofStatics` in `typeSystem/dataTypeOfName.ts`, explained
in the [README of the type system](../typeSystem/README.md)) and `libraryConversionFromDB` in
`queryBuilders/AbstractQueryBuilder.ts`.

## The compile errors

A member that the query can't use in its state, or that its database doesn't have, is typed as `CompileError<MESSAGE>`:
an object with the message as its only key. The member stays in the autocompletion, and calling it gives an error that
reads the message. `CompileErrorInThisState` is `any` where the interface is instantiated with `any`, so the classes
that implement the fluent interfaces still implement the member. The fluent interfaces that use them are in
[`src/expressions/`](../expressions/), explained in the [README of the query builders](../queryBuilders/README.md).

## Invariants and traps

- **The `N*` names are matched by prefix.** A new form must keep the database and the connection first and end in
  `/`, or `NGetDBFrom`, `NGetNameFrom` and `NAsLeftJoin` stop matching it.
- **A mark of the types has no value at run time.** It is imported with `import type`; there is no `value[source]` to
  read.

## How it is tested

The `types.negative` cells and the `assertType` of every cell of the matrix; `bun run validate` compiles them with the
library.

## Extending it

- **A new kind of source** gets its `N*` form in `sourceName.ts`, its `[sourceKind]` interface in
  [`tables/TableOrViewLike.ts`](../tables/TableOrViewLike.ts), and, when it has columns derived from a table, its type in
  [`tables/tableOrViewTypes.ts`](../tables/tableOrViewTypes.ts).
- **A new mark** is an `export declare const x: unique symbol` in `marks.ts`, named for how it reads in an error. A key
  the code reads at run time doesn't go here: it is a `Symbol` in the module that reads it.
