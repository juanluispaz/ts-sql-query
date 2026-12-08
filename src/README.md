# The source of the library

The map of `src/`: its layers, the path of a query from the user's call to the rows it returns, where each rule of the
library is applied, and where it is tested. Each folder has a document of its own that says how it is built; this one
only says what is where and links to it. The rules themselves are in [`CLAUDE.md`](../CLAUDE.md). To add a database,
an operation or a method, follow the checklists of [`GROWING.md`](./GROWING.md), which go through every folder in
order. How the types keep the work of the TypeScript compiler low, and how a change of types is measured, is in
[`COMPILER.md`](./COMPILER.md).

## The layers

The user writes against the public paths, extends a connection, declares tables on it and builds queries with its
methods. A query builder keeps what the user said; when the query is executed, the SQL builder of the connection writes
the SQL, the query runner sends it, and the query builder reads the rows with the conversions of the connection.

The folders follow an order of layers, from the bottom up: a module imports a value only from its level or a lower
one, without a cycle between two folders of the same level (but three pairs of level 3, coupled on purpose), and a type from a higher
one only when it is a contract (a folder of types only, a module of public types, or the
contract of the SQL builder). The rules of where each thing lives, and the reasons, are in
[`CONVENTIONS.md` §7](./CONVENTIONS.md#7-where-each-thing-lives); `test/runners/general/FolderLayers.test.ts` checks
them. The root of `src/` has no `.ts`: a file is in the folder of its concept, and what is public is said by
`exports/`, not by the place of a file.

| Level | Folder | What lives there | Its document |
|---|---|---|---|
| 0 | [`objects/`](./objects/) | The questions every layer asks of a value of JavaScript (`plainObjects.ts`: `isObjectLike`, `isPlainObject`, `propertyOf`), the messages of the errors too | [objects/README.md](./objects/README.md) |
| 1 | [`errors/`](./errors/) | The errors of the library and the union of their reasons (`TsSqlError`, `TsSqlErrorReason`, ...), and the value written in the message of an error (`valueForMessage.ts`) | [errors/README.md](./errors/README.md) |
| 1 | [`vocabulary/`](./vocabulary/) | The types every layer speaks: the `N*` names of a source, the keys of the marks, the compile errors, the helpers over the type of an object | [vocabulary/README.md](./vocabulary/README.md) |
| 1 | [`values/`](./values/) | The values of JavaScript without a query: the calendar, the texts of a date, the exact decimals, and `temporal/` (how the library reaches Temporal, the texts of its values) | [values/README.md](./values/README.md) |
| 2 | [`sqlDataTypes/`](./sqlDataTypes/) | The public model of the SQL data types (`SqlDataType`), their native names, read and written, and the caches kept on them | [sqlDataTypes/README.md](./sqlDataTypes/README.md) |
| 2 | [`typeAdapters/`](./typeAdapters/) | The public API of the type adapters and their contexts, and the adapters the library offers for every database | [typeAdapters/README.md](./typeAdapters/README.md) |
| 3 | [`typeSystem/`](./typeSystem/) | The data types of the value sources as classes (`IntType`, the families the user extends), their methods, the gates of each position, the registry of data types, and the options of the Temporal methods (`temporalOptions/`) | [typeSystem/README.md](./typeSystem/README.md) |
| 3 | [`nodes/`](./nodes/) | The run time of a value source: how it was made, how it is written in SQL and what it reaches; the creation and the recognition of each node, the builders of fragments, `Default`, the raw fragments and the protocol of the parts of a query | [nodes/README.md](./nodes/README.md) |
| 3 | [`tables/`](./tables/) | `Table`, `View`, `Values`, what they are at run time, the `with`s, the columns of a `with` or a compound select, and the types of a source and of a column | [tables/README.md](./tables/README.md) |
| 4 | [`queryRunners/`](./queryRunners/) | The `QueryRunner` interface, its bases, one runner per driver, the wrappers and mocks, the error mappers; the context of a query (`QueryContext`, made only by the library) and what only the runners use: the rule of the parameters of each database, the zones, the isolation levels, the functions SQLite gets registered | [queryRunners/README.md](./queryRunners/README.md), and [queryRunners/CONTRACT.md](./queryRunners/CONTRACT.md) for what each runner sends and delivers per data type |
| 5 | [`sqlBuilders/`](./sqlBuilders/) | One SQL builder per dialect over `AbstractSqlBuilder`: writes the SQL text and fills the params; the contexts of a construction (`SqlBuildContext`, the context of the type adapters and the chain of a conversion) | [sqlBuilders/README.md](./sqlBuilders/README.md) |
| 6 | [`complexProjections/`](./complexProjections/) | The types of nested projections, of left joins, `with`s and compound selects, the picking, and the two result shapes (optionals as `null` or as `undefined`) | [complexProjections/README.md](./complexProjections/README.md) |
| 6 | [`expressions/`](./expressions/) | The interfaces the user sees for each state of a statement (`SelectExpression`, `ExecutableUpdate`, ...), the fragments and the dynamic definitions; only types | [expressions/README.md](./expressions/README.md); the classes that implement them in [queryBuilders/README.md](./queryBuilders/README.md) |
| 6 | [`queryBuilders/`](./queryBuilders/) | The immutable objects the user holds while writing a query; they are the data the SQL builder reads, execute the query and read its rows | [queryBuilders/README.md](./queryBuilders/README.md) |
| 7 | [`connections/`](./connections/) | One connection per database, and the public type `Connection`: creates the queries and the values, manages the transactions, owns the conversion of the values (`transformValueToDB`, `transformValueFromDB`) and the options | [connections/README.md](./connections/README.md) |
| 8 | [`dynamic/`](./dynamic/) | The public types of the dynamic queries over a model: `FilterOf`, `DynamicDefinitionForModel`, `OrderByForModel`, `DynamicPick` | [dynamic/README.md](./dynamic/README.md); the user documentation, `docs/dynamic/` |
| 8 | [`extras/`](./extras/) | Helpers for the user outside the query builder: `sync`, `DeepPick`/`DeepOmit`, `SelectedRow`, `extractColumnsFrom` | [extras/README.md](./extras/README.md) |
| 9 | [`exports/`](./exports/) | The public surface: the only files the `exports` map of `package.json` points at. `v2/` has the paths of version 2 (`index.ts` for `ts-sql-query`, one file per database, one per driver of a database); `v1/` the paths of version 1, which re-export from `v2/` with `@deprecated` and define only the few names version 2 dropped or changed | [CLAUDE.md, "When adding or changing public behavior"](../CLAUDE.md#when-adding-or-changing-public-behavior) |
| — | [`undistributed/`](./undistributed/) | What the compiler checks with the library but isn't published: `simplifiedQueryDefinition.ts` (a hand-kept map of the public types), `statementConformance.ts` (each class of a statement serves every state of its interfaces) and `testing/` (the internal names the tests import: `index.ts` for a test, `infra.ts` for the shared infrastructure of the tests, each name with its reason). Nothing of the library imports from it | [CLAUDE.md, "Architecture"](../CLAUDE.md#architecture) |

What is of one database lives in `<layer>/<db>/` of the layer that uses it (`connections/`, `sqlBuilders/`,
`queryRunners/`), with the folders `postgreSql`, `mySqlMariaDB`, `sqlServer`, `oracle` and `sqlite`.

Only the files of `exports/` are paths of the package. A name they don't re-export is implementation detail, reachable
only through the `__UNSUPPORTED__/*` path.

## A query, there and back

`connection.selectFrom(tCustomer).where(...).select({...}).executeSelectMany()`, step by step:

1. **The query is created.** `selectFrom` of [`AbstractConnection`](./connections/AbstractConnection.ts) returns a new
   [`SelectQueryBuilder`](./queryBuilders/SelectQueryBuilder.ts) with the SQL builder of the connection, typed as the
   interfaces of [`expressions/`](./expressions/). See
   [connections/README.md](./connections/README.md) and [queryBuilders/README.md](./queryBuilders/README.md).
2. **Each method returns a copy.** `where`, `select`, ... start with `derive` of the data of the query (its `[impl]`),
   which makes the copy with a copy constructor that writes every field by name:
   [queryBuilders, "`derive` and the copy constructors"](./queryBuilders/README.md#derive-and-the-copy-constructors).
3. **The values are value sources.** A column, `tCustomer.name.contains('a')` or a constant is an instance of the class
   of its data type with a node that says how it was made:
   [typeSystem/README.md](./typeSystem/README.md#a-value-source-is-its-data-type-plus-where-it-is) and
   [nodes/README.md](./nodes/README.md#the-node-is-the-state-of-a-value-source). Its types (optionality, source, projection) are checked
   by the compiler; the type of the result is computed by [`complexProjections/`](./complexProjections/README.md).
4. **The SQL is written.** `execute*` calls `buildQuery()` of the data of the query, which declares the columns of its
   result (`declareResultColumns`: what the library knows of each one in the context of the query, and the alias
   `addResultColumn` of the query runner gives it, [queryRunners, "The columns of the result"](./queryRunners/README.md#the-columns-of-the-result))
   and calls `buildSelect(this.asSelectData(), new SqlBuildContext(this.params = []))`: the data of the select is the
   `SelectData` the SQL builder reads. Each value source writes itself through its node, which calls back the method of the
   SQL builder for its operation. The state of the construction is in `SqlBuildContext`:
   [queryBuilders, "Building the SQL"](./queryBuilders/README.md#building-the-sql),
   [sqlBuilders, `SqlBuildContext`](./sqlBuilders/README.md#sqlbuildcontext-the-state-of-one-construction),
   [sqlBuilders, "How a select is written"](./sqlBuilders/README.md#how-a-select-is-written).
5. **Each parameter.** `appendValue` converts the value with `transformParamToDB`, through the chain of
   conversions (`nextTypeAdapter`: type adapters, the data type class, the connection's `transformValueToDB`); then
   `appendParam` writes what the library knows of it in the context of the query, asks the query runner for its
   placeholder with `addParam` (each runner's is its binding in `queryRunners/queryRunnerParams.ts`) and passes the
   placeholder through `transformPlaceholder`:
   [CONTRACT §1 "Sending"](./queryRunners/CONTRACT.md#sending),
   [queryRunners, "A parameter, from `addParam` to the driver"](./queryRunners/README.md#a-parameter-from-addparam-to-the-driver).
6. **The context of the execution.** `executionContextOf` makes the context of this execution from the one of the
   construction, whose result columns it shares (where it was executed, the configuration of the connection); the runner receives
   it as the last argument of `executeQuery`, next to the params of the query, shared by its executions:
   [CONTRACT §4](./queryRunners/CONTRACT.md#4-the-context-of-the-query).
7. **The runner executes.** `executeQuery(queryType, sql, params, context)` passes through the wrappers and the pool, picks the
   primitive, gives the driver a copy of the params made as the driver needs them, and returns the rows keyed by
   column alias: [queryRunners, "Executing a query"](./queryRunners/README.md#executing-a-query),
   [CONTRACT §2.4 and §3.1](./queryRunners/CONTRACT.md#24-at-execution-what-each-runner-gives-its-driver).
8. **The rows are read.** `transformRow` walks the projection; `transformValueFromDB` converts each value
   through the same chain (`nextTypeAdapter.transformValueFromDB`), applied the other way round; nested objects follow the projection rules, aggregated arrays are parsed keeping their numbers:
   [queryBuilders, "Reading the result"](./queryBuilders/README.md#reading-the-result),
   [CONTRACT §1 "Reading"](./queryRunners/CONTRACT.md#reading),
   [connections, "The conversion of the values"](./connections/README.md#the-conversion-of-the-values),
   [complexProjections, "The projection rules"](./complexProjections/README.md#the-projection-rules).
9. **The errors.** A failure of the driver becomes a `TsSqlQueryExecutionError` with the reason
   `queryRunner.getErrorReason(error)` reads through the error mappers; every failure reaches the user through the
   promise of the runner (`createRejectedPromise`):
   [queryBuilders, "Executing a query and reading its rows"](./queryBuilders/README.md#executing-a-query-and-reading-its-rows),
   [queryRunners, "The errors"](./queryRunners/README.md#the-errors).

A transaction takes another path, through the connection and `executeInTransaction` / `executeBeginTransaction` of the
runner: [connections, "Transactions"](./connections/README.md#transactions),
[queryRunners, "Transactions"](./queryRunners/README.md#transactions).

## Where each rule applies

| Rule ([`CLAUDE.md`](../CLAUDE.md)) | Where it is applied |
|---|---|
| [Only the query you asked for](../CLAUDE.md#the-librarys-golden-rule--only-the-query-you-asked-for) | [queryRunners, "The golden rule"](./queryRunners/README.md#the-golden-rule); the executions of [queryBuilders](./queryBuilders/README.md#invariants-and-traps) (`executeSelectPage` the exception); one statement per SQL builder ([sqlBuilders](./sqlBuilders/README.md#invariants-and-traps)) |
| [Never throw to pre-empt an error of the database](../CLAUDE.md#other-library-rules) | [sqlBuilders, invariants](./sqlBuilders/README.md#invariants-and-traps); the checks of the conversions ([connections](./connections/README.md#the-conversion-of-the-values), [CONTRACT §2.1](./queryRunners/CONTRACT.md#21-what-the-connection-hands-to-the-runner-transformvaluetodb)) and of `addParam` ([CONTRACT §2.2](./queryRunners/CONTRACT.md#22-addparam-placeholder-cast-checks)) |
| [The best query possible, within reason](../CLAUDE.md#other-library-rules) | the hooks of the SQL builders and [the conversion of the result columns](./sqlBuilders/README.md#the-conversion-of-the-result-columns); [the hooks, by topic](./sqlBuilders/README.md#the-hooks-by-topic) |
| [Left to right, same rows on every database](../CLAUDE.md#other-library-rules) | the wrappers of the SQL builders ([invariants](./sqlBuilders/README.md#invariants-and-traps), [compound selects](./sqlBuilders/README.md#compound-selects)) |
| [The query runner and the connection](../CLAUDE.md#other-library-rules) | [CONTRACT.md](./queryRunners/CONTRACT.md); the per-database modules of [queryRunners, "The folders"](./queryRunners/README.md#the-folders); [queryRunners, invariants](./queryRunners/README.md#invariants-and-traps) |
| [A module does nothing when it is loaded](../CLAUDE.md#other-library-rules) | the one exception, `typeSystem/registerDataTypes.ts` ([typeSystem, "The registry"](./typeSystem/README.md#the-registry)); [connections, "Loading the module"](./connections/README.md#loading-the-module) |
| [No garbage on each query](../CLAUDE.md#other-library-rules) | see [The hot path](#the-hot-path) below |
| [No recursive types](../CLAUDE.md#other-library-rules) | [complexProjections, "Numbered levels, not recursion"](./complexProjections/README.md#numbered-levels-not-recursion), [the dynamic filters](./expressions/README.md#the-numbered-levels), [dynamic/](./dynamic/README.md#numbered-levels-and-a-model-that-refers-to-itself), [extras/](./extras/README.md); [typeSystem, "Checking a change"](./typeSystem/README.md#checking-a-change) |
| [Share, don't duplicate; dialect fixes through hooks and `SqlBuildContext`](../CLAUDE.md#module--typescript-conventions) | [sqlBuilders, "The hooks, by topic"](./sqlBuilders/README.md#the-hooks-by-topic) and ["Extending it"](./sqlBuilders/README.md#extending-it) |
| [Comments in `src/`: only what the code can't say](../CLAUDE.md#module--typescript-conventions) | every folder; the design knowledge goes to the document of its folder (the ones linked here) |
| [The public surface and adding a public symbol](../CLAUDE.md#when-adding-or-changing-public-behavior) | [`exports/`](./exports/); [queryRunners, "What is public"](./queryRunners/README.md#what-is-public); public types defined in their public modules (`queryRunners/QueryRunner.ts`, `typeAdapters/TypeAdapter.ts`, `tables/Table.ts`, ...), next to their implementation ([CONVENTIONS.md §7](./CONVENTIONS.md#7-where-each-thing-lives)) |
| [When adding result-shape logic, update both projectors](../CLAUDE.md#architecture) | [complexProjections, "The two projectors"](./complexProjections/README.md#the-two-projectors); the reading and the types share the projection rules ([queryBuilders, invariants](./queryBuilders/README.md#invariants-and-traps)) |

## The hot path

Building a query, converting a value and reading a row run on every query, so that code allocates nothing it doesn't
need. What is kept in mind: a query is copied by a copy constructor that writes each field by name, so the object
stays in fast mode ([queryBuilders, `derive`](./queryBuilders/README.md#derive-and-the-copy-constructors)); the
family of a data type class is computed once and kept as bits on the class
([typeSystem, "Adding a data type"](./typeSystem/README.md#adding-a-data-type)); the reading of the projection is computed once per
execution, never kept on the user's objects ([queryBuilders, "Reading the result"](./queryBuilders/README.md#reading-the-result));
the native name of a SQL data type is kept on it under a symbol, indexed by a small id per class of connection
([sqlDataTypes, `nativeSqlDataTypeOf`](./sqlDataTypes/README.md#the-native-name-of-a-sql-data-type-kept)), an object the library doesn't own; what is
computed once for an object of the library is a declared field of its `[impl]`, created with it, as the escaped name of a
column in its node and the one of a table and its alias in the `[impl]` of the table
([sqlBuilders, invariants](./sqlBuilders/README.md#invariants-and-traps), [`CONVENTIONS.md` §2](./CONVENTIONS.md#2-internal-state));
a value source is its class and a node with its fields written in its constructor, one shape per class of node
([nodes, "Rules"](./nodes/README.md#rules)); the context of the type adapters of a construction
(`TypeAdapterContextImpl`) initialises its fields in their declaration (the constants, and `own = new
QueryParamImpl()` and `state = this.own`), the one exception, with the lint rule off for its whole file: measured,
writing every field in its constructor made `build.select-joins` 5 to 8 % slower (the other objects of a construction,
`SqlBuildContext`, the contexts of a query and the data of a query, write them in the constructor at no cost); the handlers of a runner's promises are created once
([queryRunners, invariants](./queryRunners/README.md#invariants-and-traps)); what a construction keeps lives in its
`SqlBuildContext`, and a SQL builder reuses its two contexts of the type adapters
([sqlBuilders, invariants](./sqlBuilders/README.md#invariants-and-traps)). No closure per call, no temporary spread, no
`WeakMap` cache and no `Object.freeze`. A change to that code is measured before and after with `bun run bench`
([test/bench/README.md](../test/bench/README.md)).

## Where it is tested

- **The test matrix** (`test/db/<db>/<version>/<connector>/`): the SQL, the params, the result type and the value of
  every feature on every database, mocked or against the engine. The map is [test/README.md](../test/README.md), the
  rules [test/DESIGN.md](../test/DESIGN.md), the commands [test/CLI.md](../test/CLI.md).
- **The tests of the library itself** in [`test/runners/`](../test/runners/): `general/` for what a folder guarantees
  on its own (the copies of a query, the reading of a projection, the operations of each data type, the public paths),
  and one folder per database for each query runner called directly ([test/RUNNER_TESTS.md](../test/RUNNER_TESTS.md)).
- **The environment tests** in [`test/environments/`](../test/environments/): the process in other zones and a database
  outside UTC ([test/ENVIRONMENT_TESTS.md](../test/ENVIRONMENT_TESTS.md)).
- **The bench** in [`test/bench/`](../test/bench/README.md): time and garbage of the hot path.

The documents of the folders say which tests keep what (in "How it is tested", or "Checking a change" in the type
system).
