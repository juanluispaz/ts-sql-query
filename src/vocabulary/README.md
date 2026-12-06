# The vocabulary of the types

This folder has the types every layer speaks: where a value comes from for TypeScript (the `N*` names), the keys of
the marks of the types, the members that are a compile error with a message, and the helpers over the type of an
object. They aren't utilities of one layer: they are the vocabulary of the types the user sees, at the bottom of the
order of the layers ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)), so any folder imports
them. It is a folder of types only; the one exception today is `symbols.ts`, whose keys are `unique symbol` constants.
Read the [README of `src/`](../README.md) for the place of each layer.

## The files

| File | What it has | Who reads it |
|---|---|---|
| [`sourceName.ts`](./sourceName.ts) | The `N*` names: the string types that say for TypeScript where a value comes from (`NSource`, `NDB`, `NTable`, `NAlias`, `NAsLeftJoin`, `NAggregate`, …) and the types that read them back (`NGetDBFrom`, `NGetDBTypeFrom`, `NGetNameFrom`) | the type system, the connections, the complex projections, the expressions, the tables |
| [`symbols.ts`](./symbols.ts) | The `unique symbol` keys of the marks of the types (`source`, `type`, `connection`, `valueType`, `optionalType`, …) and the few keys with a value at run time | almost every folder |
| [`sources.ts`](./sources.ts) | `HasSource`, what has a source for TypeScript (a value source, a table, the old values, ...), and the constraints of a source of a database (`OfDB`) or of the same database as another (`OfSameDB`, `SameDB`) | the expressions, the tables, the type system, the connections |
| [`compileErrors.ts`](./compileErrors.ts) | `CompileError<MESSAGE>`: the type of a member that is a compile error with a message; `NotOnThisDatabase`, `NeedsWhere`, `NeedsRequiredColumns` | `Table`, the expressions |
| [`resultTypes.ts`](./resultTypes.ts) | `MandatoryPropertiesOf`, `OptionalPropertiesOf` | the complex projections, the expressions |
| [`objectTypes.ts`](./objectTypes.ts) | `Expand`, `UsableKeyOf`, `RequiredKeys`, and the values that a walk over a model by dotted path doesn't enter (`TerminalValue` and its parts) | the complex projections, the expressions, `src/dynamic/`, `src/extras/` |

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

## The marks of the types

[`symbols.ts`](./symbols.ts) declares the keys. Most are only types: an interface declares `[source]: SOURCE` or
`[type]: 'column'`, and no object has that property at run time. The keys with a value at run time are
`isSelectQueryObject` (the select query has it, and [`inlineSelect.ts`](../nodes/inlineSelect.ts) recognizes a select
by it) and the statics of the classes of the data types (`computedType`, `unadaptedClass`, `valueOperandClass`,
`arithmeticOperandClass`, `ofStatics`, `typesOfName`), explained in the [README of the type system](../typeSystem/README.md).

## The compile errors

A member that the query can't use in its state, or that its database doesn't have, is typed as `CompileError<MESSAGE>`:
an object with the message as its only key. The member stays in the autocompletion, and calling it gives an error that
reads the message. `CompileErrorInThisState` is `any` where the interface is instantiated with `any`, so the classes
that implement the fluent interfaces still implement the member. The fluent interfaces that use them are in
[`src/expressions/`](../expressions/), explained in the [README of the query builders](../queryBuilders/README.md).

## Invariants and traps

- **The `N*` names are matched by prefix.** A new form must keep the database and the connection first and end in
  `/`, or `NGetDBFrom`, `NGetNameFrom` and `NAsLeftJoin` stop matching it.
- **A mark of the types has no value at run time.** Reading `value[source]` gives `undefined`; the marks that have a
  value are the ones listed in [The marks of the types](#the-marks-of-the-types).

## How it is tested

The `types.negative` cells and the `assertType` of every cell of the matrix; `bun run validate` compiles them with the
library.

## Extending it

- **A new kind of source** gets its `N*` form in `sourceName.ts`, its `[type]` interface in
  [`tables/ITableOrView.ts`](../tables/ITableOrView.ts), and, when it has columns derived from a table, its type in
  [`tables/tableOrViewTypes.ts`](../tables/tableOrViewTypes.ts).
- **A new mark** is a `unique symbol` in `symbols.ts`; it has no value at run time unless it is listed in
  [The marks of the types](#the-marks-of-the-types).
