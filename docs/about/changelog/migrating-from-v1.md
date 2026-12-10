# Migrating from v1

This page lists what you have to change in an application that runs on `ts-sql-query` v1: what stops compiling, and what keeps compiling but needs you to do something. What v2 changes by itself, with nothing to do unless your code relied on the old result (wrong results of v1 that are now right, the SQL text), is in [Behavior changes from v1](behavior-changes-from-v1.md).

Work through it in this order:

1. Update to v1.69.0, the last version of v1, and fix its deprecation warnings. Much of what stops compiling in v2 is deprecated there, some of it for years: since v1.24.0 (21 Dec 2021) the comparisons with a value that can be `null` or `undefined`, since v1.60.0 (25 Feb 2024) the connections with the types of `ts-extended-types`, since v1.61.0 (2 Mar 2024) composing and splitting results. Each section below says since which version of v1 a thing is deprecated; what doesn't say it was never deprecated, and is new in v2.
2. [Update the packaging and the imports](#packaging-and-imports).
3. [Fix what stops compiling](#what-stops-compiling): the compiler points at each place.
4. [Do what is needed although it compiles](#what-to-change-although-it-compiles): nothing warns you about these. Start by setting [the version of your database](#set-the-version-of-your-database).
5. Read [Behavior changes from v1](behavior-changes-from-v1.md), to know which results change by themselves, and update your test snapshots and log searches: the SQL text changes in many places.

## Packaging and imports

- **ESM only.** The CommonJS build is gone. Move your application to ESM, or load the library with a dynamic `import()`.
- **Node.js 22 or newer** (or [Bun](../../index.md)).
- **TypeScript 7 or newer**, with `moduleResolution` `"node16"`, `"nodenext"` or `"bundler"`, because of the `exports` map.
- **The paths of v1 keep working, and say where each name is now.** The connections, the query runners, `Connection`, `Table`, `View`, `TypeAdapter`, `Values`, `dynamicCondition`, `extras/types`, `extras/utils` and `extras/IDEncrypter` are imported from the same paths as in v1, and so are the filter types of a dynamic condition, from `ts-sql-query/expressions/dynamicConditionUsingFilters`, and `PromiseProvider`, from `ts-sql-query/utils/PromiseProvider`. Each name they export is marked deprecated, and your editor shows the path to import it from in v2:

    | v1 path | v2 path |
    |---|---|
    | `ts-sql-query/Connection`, `Table`, `View`, `TypeAdapter`, `Values`, `dynamicCondition`, `extras/types`, `extras/utils`, `expressions/dynamicConditionUsingFilters`, `utils/PromiseProvider` | `ts-sql-query` |
    | `ts-sql-query/connections/PostgreSqlConnection`, `MySqlConnection`, ... | `ts-sql-query/postgresql`, `ts-sql-query/mysql`, ...: the path of the database |
    | `ts-sql-query/connections/SqliteConfiguration` | `ts-sql-query/sqlite` |
    | `ts-sql-query/queryRunners/PgPoolQueryRunner`, `MySql2QueryRunner`, ... | `ts-sql-query/postgresql/pg`, `ts-sql-query/mysql/mysql2` (or `ts-sql-query/mariadb/mysql2` for MariaDB), ...: the path of the database and the driver |
    | `ts-sql-query/queryRunners/MockQueryRunner`, `NoopQueryRunner`, `ConsoleLogQueryRunner`, `InterceptorQueryRunner`, `LoggingQueryRunner`, `QueryRunner` | `ts-sql-query` |
    | `ts-sql-query/queryRunners/ConsoleLogNoopQueryRunner` | `new ConsoleLogQueryRunner(new NoopQueryRunner(config))`, from `ts-sql-query` |

    `ts-sql-query/extras/IDEncrypter` has no path in version 2: `IDEncrypter` and `isValidEncryptedID` are kept there, deprecated, only so the ids your application already published can still be read; the texts are the same as in version 1. They can be forged, so don't use them for new ids: see [Public ids](../../advanced/id-manipulation.md).

    The paths of v1 will be removed in the next major version. See [the paths of v2](../../index.md#install) for the full list.

- **What v1 didn't publish can't be imported.** Anything outside the `exports` map fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`:

    | v1 import | v2 |
    |---|---|
    | `ts-sql-query/connections/AbstractConnection`, `AbstractAdvancedConnection`, `Abstract<database>Connection` (this one deprecated since v1.69.0) | Extend the connection of your database, like `PostgreSqlConnection` |
    | `ts-sql-query/connections/NoopDBConnection` | Removed, and `'noopDB'` with it from `DatabaseType`. Extend the connection of your database and give it a `NoopQueryRunner` (results that don't matter; wrap it in a `ConsoleLogQueryRunner` to see the SQL) or a `MockQueryRunner` (your function receives each query with its parameters and gives its result), from `ts-sql-query` |
    | `ts-sql-query/queryRunners/AbstractQueryRunner`, `AbstractPoolQueryRunner`, `ChainedQueryRunner`, `SqlTransactionQueryRunner`, `ManagedTransactionQueryRunner` | `ts-sql-query/__UNSUPPORTED__/queryRunners/...` |
    | `ts-sql-query/queryRunners/ManagedTransactionPoolQueryRunner` | `AbstractPoolQueryRunner`, from `ts-sql-query/__UNSUPPORTED__/queryRunners/AbstractPoolQueryRunner` |
    | `ts-sql-query/expressions/*` (but `expressions/dynamicConditionUsingFilters`), `utils/*` (but `utils/PromiseProvider`), `internal/*`, `queryBuilders/*`, `sqlBuilders/*` | The internal module, under `ts-sql-query/__UNSUPPORTED__/<its path in src>`, with the organization of version 2: the paths are not those of version 1 |
    | `ts-sql-query/typeMarks/*`, `ts-sql-query/databases` | Removed |
    | `ts-sql-query/queryRunners/PromiseBasedQueryRunner`, `PromiseBasedWithSqlTransactionQueryRunner`, `PromiseBasedPoolQueryRunner`, `PromiseBasedAbstractQueryRunner`, `OracleUtils` (deprecated since v1.69.0) | Removed. Extend `ManagedTransactionQueryRunner`, `SqlTransactionQueryRunner` or `AbstractPoolQueryRunner`, from `__UNSUPPORTED__`; see [your own query runner](#your-own-query-runner-and-the-connection-of-the-driver) |

    `__UNSUPPORTED__` reaches the internals of the library, with no stability guarantee.

- **Dependencies.** `chained-error` and `ts-extended-types` are gone: remove any import of them from your code. The page of each query runner ([pg](../../databases/postgresql/query-runners/pg.md), for example) says which driver versions it is tested on, so check yours before updating.

## What stops compiling

The compiler finds all of these. This section is what to write instead.

### Renamed

Most of these names were already deprecated in v1, which kept them working and showed the new name in your editor; the last column says since which version. `smaller`, `larger`, `smallAs` and `largeAs` have been deprecated since v1.15.0, released on 3 Oct 2021.

| v1 | v2 | Deprecated in v1 since |
|---|---|---|
| `.smaller(...)`, `.smallerIfValue(...)` | `.lessThan(...)`, `.lessThanIfValue(...)` | v1.15.0, 3 Oct 2021 |
| `.larger(...)`, `.largerIfValue(...)` | `.greaterThan(...)`, `.greaterThanIfValue(...)` | v1.15.0, 3 Oct 2021 |
| `.smallAs(...)`, `.smallAsIfValue(...)` | `.lessOrEqual(...)`, `.lessOrEqualIfValue(...)` | v1.15.0, 3 Oct 2021 |
| `.largeAs(...)`, `.largeAsIfValue(...)` | `.greaterOrEqual(...)`, `.greaterOrEqualIfValue(...)` | v1.15.0, 3 Oct 2021 |
| `.lessOrEquals(...)`, `.lessOrEqualsIfValue(...)` | `.lessOrEqual(...)`, `.lessOrEqualIfValue(...)` | v1.68.0, 14 Jun 2026, for a typo in the name |
| `.greaterOrEquals(...)`, `.greaterOrEqualsIfValue(...)` | `.greaterOrEqual(...)`, `.greaterOrEqualIfValue(...)` | v1.68.0, 14 Jun 2026, for a typo in the name |
| `.substract(...)` | `.subtract(...)` | v1.68.0, 14 Jun 2026, for a typo in the name |
| `.mod(...)` | `.modulo(...)` | v1.15.0, 3 Oct 2021 |
| `.lower()`, `.upper()` | `.toLowerCase()`, `.toUpperCase()` | v1.15.0, 3 Oct 2021 |
| `.ltrim()`, `.rtrim()` | `.trimLeft()`, `.trimRight()` | v1.15.0, 3 Oct 2021 |
| `.replace(...)`, `.replaceIfValue(...)` | `.replaceAll(...)`, `.replaceAllIfValue(...)` | v1.22.0, 24 Oct 2021 |
| `mergeType(...)` | `connection.dynamicBooleanExpressionUsing(...)` | v1.61.0, 2 Mar 2024 |
| `PickValuesPathWitAllProperties`, `PickValuesPathWitAllPropertiesProjectedAsNullable` | `PickValuesPathWithAllProperties`, `PickValuesPathWithAllPropertiesProjectedAsNullable` | v1.69.0, the last version of v1, for a typo in the name |
| `QueryExecutor` from `MockQueryRunner` | `MockQueryExecutor`, from `ts-sql-query` | v1.69.0, the last version of v1 |
| `queryRunner.getCurrentNativeTransaction()` | `queryRunner.getCurrentNativeConnection()`, which returns the connection of the transaction on every query runner. In v1 it returned the transaction only with `mssql` and postgres.js (and `PrismaQueryRunner`, `AnyDBQueryRunner`, `LoopBackQueryRunner`); with `pg`, `mysql2`, `mariadb`, `oracledb` and the SQLite drivers it returned `undefined` | Not deprecated |
| `QueryType` from `MockQueryRunner`, `InterceptorQueryRunner` or `LoggingQueryRunner` | `QueryType` from `ts-sql-query` | Not deprecated; v1.69.0 also exports it from `ts-sql-query/queryRunners/QueryRunner` |

The renamed types (`PickValuesPathWit...`, `QueryExecutor`, `QueryType` from a query runner) keep compiling when you import them from their path of v1, marked deprecated, until you rename them; so do `TyeSafeConnection`, `TyeUnsafeConnection` and `TypeSafeDynamicCondition`, below.

The rules of a [dynamic condition](../../dynamic/helper-types/conditions.md) were renamed in the same way: see [the rules of a dynamic condition](#the-rules-of-a-dynamic-condition).

### The rules of a dynamic condition

The rules of a [dynamic condition](../../dynamic/helper-types/conditions.md) were renamed in the same way. A filter written in your code with an old name doesn't compile: write the new one. A filter that comes from a request or another system, which has no type, keeps working: `withValues` applies an old name as its new one, so the systems that send them don't have to change at the same time as your application.

| v1 rule | v2 rule | Deprecated in v1 since |
|---|---|---|
| `smaller`, `smallerIfValue` | `lessThan`, `lessThanIfValue` | v1.15.0, 3 Oct 2021 |
| `larger`, `largerIfValue` | `greaterThan`, `greaterThanIfValue` | v1.15.0, 3 Oct 2021 |
| `smallAs`, `smallAsIfValue` | `lessOrEqual`, `lessOrEqualIfValue` | v1.15.0, 3 Oct 2021 |
| `largeAs`, `largeAsIfValue` | `greaterOrEqual`, `greaterOrEqualIfValue` | v1.15.0, 3 Oct 2021 |
| `lessOrEquals`, `lessOrEqualsIfValue` | `lessOrEqual`, `lessOrEqualIfValue` | v1.69.0, the last version of v1, for a typo in the name |
| `greaterOrEquals`, `greaterOrEqualsIfValue` | `greaterOrEqual`, `greaterOrEqualIfValue` | v1.69.0, the last version of v1, for a typo in the name |

`smaller`, `larger`, `smallAs` and `largeAs` have been deprecated since 2021. `lessOrEquals` and `greaterOrEquals` are different: until v1.68.0 they were the only names of these rules in a dynamic condition, since `lessOrEqual` and `greaterOrEqual` only arrive there in v1.69.0, so a filter written for v1 is likely to use them.

### Removed connections and query runners

| v1 | v2 | Deprecated in v1 since |
|---|---|---|
| `TypeSafePostgreSqlConnection`, `TypeSafeMySqlConnection`, ... | The connection without the prefix, like `PostgreSqlConnection`. Values are plain `number`, `string` and `Date`, not the `int`, `double`, `uuid`, `LocalDate`, ... of `ts-extended-types` | v1.60.0, 25 Feb 2024 |
| `TyeSafeConnection`, `TyeUnsafeConnection` from `ts-sql-query/Connection`; `TypeSafeDynamicCondition` from `ts-sql-query/dynamicCondition` | `Connection`, `DynamicCondition`, from `ts-sql-query` | v1.69.0 |
| `AnyDBQueryRunner`, `AnyDBPoolQueryRunner`, `LoopBackQueryRunner` (their projects are no longer maintained) | The query runner of your driver | v1.54.0, 26 Jun 2023 |
| `MsNodeSqlV8QueryRunner`, `TediousQueryRunner`, `TediousPoolQueryRunner` | [`MssqlPoolQueryRunner`](../../databases/sqlserver/query-runners/mssql.md) | v1.60.0, 25 Feb 2024 (`TediousPoolQueryRunner`, of `tedious-connection-pool`, since v1.54.0, 26 Jun 2023) |
| `MySqlQueryRunner`, `MySqlPoolQueryRunner` (the `mysql` driver is no longer maintained) | [`MySql2QueryRunner`, `MySql2PoolQueryRunner`](../../databases/mysql/query-runners/mysql2.md) | v1.66.0, 14 Jun 2025 |
| `SqliteQueryRunner` (the `sqlite` package is no longer maintained) | [`BetterSqlite3QueryRunner`](../../databases/sqlite/query-runners/better-sqlite3.md), [`NodeSqliteQueryRunner`](../../databases/sqlite/query-runners/node_sqlite.md) | v1.66.0, 14 Jun 2025 |
| `Sqlite3QueryRunner` (the `sqlite3` driver, deprecated by its maintainers) | [`BetterSqlite3QueryRunner`](../../databases/sqlite/query-runners/better-sqlite3.md), [`NodeSqliteQueryRunner`](../../databases/sqlite/query-runners/node_sqlite.md), on Bun [`BunSqliteQueryRunner`](../../databases/sqlite/query-runners/bun_sqlite.md), or [`Sqlite3WasmOO1QueryRunner`](../../databases/sqlite/query-runners/sqlite-wasm-OO1.md) | v1.69.0 |
| `PrismaQueryRunner` | On PostgreSQL, the `pg` query runners, which can [share the pool and the transaction with Prisma](../../configuration/query-runners/combining-with-another-library.md#example-prisma). On other databases there is no replacement that shares them | v1.69.0; its short-running transactions since v1.60.0, 25 Feb 2024 |

### Removed features

| v1 | v2 | Deprecated in v1 since |
|---|---|---|
| `compose`, `composeDeletingInternalProperty`, `composeDeletingExternalProperty`, `withOne`, `withMany`, ... `split`, `splitOptional`, `splitRequired`, `guidedSplitOptional`, `guidedSplitRequired`, and `mapForGuidedSplit`, `prefixCapitalized`, `prefixDotted`, `prefixMapFor...` | [Complex projections](../../queries/complex-projections.md) or [aggregate as an object array](../../queries/aggregate-as-object-array.md) | v1.61.0, 2 Mar 2024; announced as legacy, to be removed, since v1.54.0, 26 Jun 2023 |
| Columns `'stringInt'`, `'stringDouble'`, `.asStringInt()`, `.asStringDouble()` | `'bigint'`, or a class of yours that extends [`IntegersType` or `RealsType`](../../advanced/data-types/own-data-types.md#the-families); `.asInt()`, `.asBigint()`, `.asDouble()` | v1.60.0, 25 Feb 2024 |

A connection of yours no longer reaches the internals v1 left `protected`: `__sqlBuilder` (the SQL builder of the connection) is no longer a member of the connection, and a subclass that read it doesn't compile. Its use was internal; the protected options and methods the documentation describes for each connection stay.

### The conditions of a query

`where`, `on` and `having` can be called several times, in a select, a delete, an update and an insert on conflict (the `where` of `onConflictOn(...)` and of the update of a conflict), and the conditions are joined with `and`. The `and(...)` and `or(...)` that continued the last `where`, `on` or `having` of the query are gone, and so are `dynamicWhere()`, `dynamicOn()` and `dynamicHaving()`, which started a condition to be continued with them. The clauses of a select after its tables, and the `set` and `where` of an update, can come in any order (see [The order of the clauses](../../queries/select.md#the-order-of-the-clauses)):

| v1 | v2 |
|---|---|
| `.where(a).and(b)` | `.where(a).where(b)` |
| `.where(a).or(b)` | `.where(a.or(b))` |
| `.on(a).and(b)` | `.on(a).on(b)` |
| `.dynamicWhere()` with `and`/`or` added in `if`s | a [condition built in a variable](../../dynamic/going-further/building-conditions.md#a-condition-in-a-variable), given to `.where(condition)` |
| `.dynamicOn()` with `and`/`or` added in `if`s | a condition built in a variable, given to `.on(condition)`; `.dynamicOn()` with nothing added is a join without `on` |
| `.having(a).and(b)` | `.having(a).having(b)` |
| `.dynamicHaving()` with `and`/`or` added in `if`s | a condition built in a variable with [`dynamicHavingExpressionUsing`](../../dynamic/going-further/building-conditions.md#the-condition-of-a-having), which accepts aggregates, given to `.having(condition)` |

The SQL is the same. A `.where(a).or(b).and(c)` is `(a or b) and c`, as it was: write `.where(a.or(b).and(c))`.

### Types that now reject what compiled

These compiled in v1 and ran. Of them, v1 deprecated the comparisons with a value that can be `null` or `undefined` (since v1.24.0, 21 Dec 2021) and, in v1.69.0, the custom type with one generic argument; the rest is new in v2. Queries the database rejected, which never worked, also stop compiling now: they need nothing from you, and are listed in [Behavior changes from v1](behavior-changes-from-v1.md#queries-that-never-worked-no-longer-compile).

**A JavaScript value that can be `null` or `undefined`.** The overloads of the column operations that accepted one are gone, because a comparison with `null` silently matches nothing. They have been deprecated since v1.24.0 (21 Dec 2021). Use the `IfValue` variant, or see [how to compare against a null value](../limitations.md#how-to-compare-against-a-null-or-undefined-value).

```typescriptreact
// v1
.where(tCustomer.birthday.equals(birthdayThatCanBeUndefined))
```

```ts
// v2
const birthdayThatCanBeUndefined = undefined as Date | undefined

const customers = await connection.selectFrom(tCustomer)
    .where(tCustomer.birthday.equalsIfValue(birthdayThatCanBeUndefined))
    .select({ id: tCustomer.id })
    .executeSelectMany()
```

**A custom type is a data type of its family.** A custom type isn't given by its names any more (`'custom', 'RgbColor'`): it is a data type of the family of what its values can do, which the family makes with `of`, with your TypeScript type and its type name, written where the names went. This applies to columns, constants, fragments, arguments, function results and sequences. The form with one generic argument, deprecated in v1.69.0, is gone with it:

```typescriptreact
import { EqualableType } from 'ts-sql-query'

// v1
this.column<RgbColor>('ColumnName', 'custom', 'RgbColor')
this.column<RgbColor, 'RgbColor'>('ColumnName', 'custom', 'RgbColor')
// v2
this.column('ColumnName', EqualableType.of<RgbColor, 'RgbColor'>('RgbColor'))
```

The family of each custom type, all of them exported by `ts-sql-query` (see [Your own types](../../advanced/data-types/own-data-types.md#the-families)):

| v1 | v2 |
|---|---|
| `'customInt', 'Name'` | `IntegersType.of<T, 'Name'>('Name')` |
| `'customDouble', 'Name'` | `RealsType.of<T, 'Name'>('Name')` |
| `'customUuid', 'Name'` | `UuidsType.of<T, 'Name'>('Name')` |
| `'customLocalDate', 'Name'` | `LocalDatesType.of<T, 'Name'>('Name')` |
| `'customLocalTime', 'Name'` | `LocalTimesType.of<T, 'Name'>('Name')` |
| `'customLocalDateTime', 'Name'` | `LocalDateTimesType.of<T, 'Name'>('Name')` |
| `'enum', 'Name'` | `EnumType.of<T, 'Name'>('Name', null)`, or with its values instead of `null` |
| `'custom', 'Name'` | `EqualableType.of<T, 'Name'>('Name')` |
| `'customComparable', 'Name'` | `ComparableType.of<T, 'Name'>('Name')` |

`of` gives the same class each time for the same type name, so the same type written in several places is one type. An enumeration takes its values, and v2 sends and reads only them: `null` keeps what v1 did, any value goes, and with the values, a value that isn't one of them is rejected (see [Your own types](../../configuration/data-types.md#your-own-types)). A type used in many places can also be a class declared once, imported where it's used:

```typescriptreact
import { EqualableType } from 'ts-sql-query'

abstract class RgbColorType extends EqualableType<RgbColor, 'RgbColor'> {
    static override readonly type = 'RgbColor'
}
this.column('ColumnName', RgbColorType)
```

A type adapter receives the class of the type, with the type name in `type`, `'RgbColor'`.

**A column of a custom type in `DynamicCondition`.** The definition of a dynamic condition gives such a column by its class, `total: MoneyType`, instead of a tuple, `total: ['customDouble', Money]`, and its filter is the one of its class, `FilterOf<MoneyType>`, instead of `CustomIntFilter<T>`, `CustomDoubleFilter<T>`, the filters of the custom dates and `CustomUuidFilter<T>`. `DynamicCondition` imported from the paths of v1 (`ts-sql-query/dynamicCondition`, `ts-sql-query/expressions/dynamicConditionUsingFilters`) still takes the tuples, deprecated; the one of `ts-sql-query` doesn't.

**The filter of a field of a dynamic condition.** `NumberFilter`, `StringFilter`, `ComparableFilter<T>` and the other filters are `FilterOf` with the data type of the field in `ts-sql-query`: `FilterOf<IntType>` for `NumberFilter`, `FilterOf<StringType>` for `StringFilter`, `FilterOf<MoneyType>` for the filter of a column of `MoneyType`. Imported from `ts-sql-query/expressions/dynamicConditionUsingFilters` they keep compiling, deprecated. The text operators of a uuid of yours take a `string`, as those of a `uuid`.

**A filter of a dynamic condition nested more than 10 filters deep.** `not`, `and` and `or` written in place nest up to 10 filters deep, and each group of the definition starts its count again: a deeper filter written in place no longer compiles. Build the inner part in a variable typed `DynamicCondition` (see [How deep a filter goes](../../dynamic/caller-decides/filters.md#how-deep-a-filter-goes)).

**A select with an aggregate and a column of a table, without a group by.** SQLite and MariaDB ran it, with the value of any row of the group; the other databases rejected it. Group by the column, or take any value of the group with [`anyValue`](../../queries/aggregate-and-group-by.md#any-value-of-the-group) if it is the same in the whole group:

```ts
const customersPerCompany = await connection.selectFrom(tCustomer)
    .select({
        companyId: tCustomer.companyId,
        customerCount: connection.count(tCustomer.id)
    })
    .groupByNonAggregatedColumns()
    .executeSelectMany()
```

See [grouping by every non-aggregated column](../../queries/aggregate-and-group-by.md#grouping-by-every-non-aggregated-column).

**`ceil()`, `floor()` and `round()` of an integer.** A `bigint` and an integer of yours (`IntegersType`) don't have them: on an integer they gave the same value. Remove the call.

**A value of the query in `limit` or `offset`.** On Oracle, PostgreSQL, SQLite and SQL Server it is an integer (`int`, `bigint` or an integer of yours) that refers to no table and is never null: a `double` doesn't compile, convert it with `asInt()`. On MariaDB and MySQL it is an integer given with `const` (see [Queries that never worked no longer compile](behavior-changes-from-v1.md#queries-that-never-worked-no-longer-compile)).

**`executeInsertOne()` on a multi-row insert with `onConflictDoNothing()`.** It is not offered, since the conflict can skip every row: use `executeInsert()`.

**An object of a select over a view that puts a column of a left join of the view with a constant, or the column inside `valueWhenNull` with another column of the same left join.** A column of a select used as a view (`forUseInQueryAs`) is a column of the left join it comes from, as in the select of the view: the object follows [rule 2](../../queries/complex-projections.md#rule-2-all-the-columns-from-the-same-left-join) and is absent when the join of the view found no row. In v1 it was always there, so code that reads it without checking it (`row.x.c`) doesn't compile: check that it exists (`row.x?.c`). See [Left joins and objects in the view](../../queries/cte-subqueries.md#left-joins-and-objects-in-the-view).

**An object of a select over a view that puts a column that the select of the view marked with `asRequiredInOptionalObject()` with a required column.** The column keeps its mark outside the view, as in the select of the view: the object follows [rule 1](../../queries/complex-projections.md#rule-1-a-value-marked-as-required-in-the-optional-object) and is absent when that column is null. In v1 the object was typed as always there, although the row didn't bring it when the value was null; now it is optional (`x?:`), so code that reads it without checking it (`row.x.i`) doesn't compile: check that it exists (`row.x?.i`).

**An object of a left join with a value about the missing row.** `isNull()`, `isNotNull()` or `valueWhenNull(…)` of a column required in its table, or a `count`, `countAll`, `countDistinct` or `aggregateAsArray…`, keeps the object of the left join when the join finds no row (see [Behavior changes from v1](behavior-changes-from-v1.md#values-with-a-way-back)): the object is required, and the other columns of the join are optional in it (`id?:`). Code that read such a column as required after checking the object (`if (r.assignee) r.assignee.id.toFixed()`) doesn't compile: check the column (`r.assignee.id?.toFixed()`), or mark a column of the join with `asRequiredInOptionalObject()` to keep the object of v1.

**The rows given to `expandTypeFromDynamicPickPaths`.** It and `expandTypeProjectedAsNullableFromDynamicPickPaths` take only the result of a select of what `dynamicPickPaths` picked from the same fields. In v1 they took any rows and gave them the properties picked, also rows of another select that didn't have them. Rows with a value of another type for a field, or without every field (like the rows of `select({ id })`, or rows written by hand with only some of the fields, unless they are an array typed as the pick of the names passed, as an array of the rows of `select({ id })` is with no name to pick and `'id'` always included), don't compile: pass the result of `select(dynamicPickPaths(...))`, with other columns next to it if you need them (`{ ...dynamicPickPaths(...), total: ... }`), or an array typed as the pick of the names passed (`PickValuesPath` or `PickValuesPathWithAllProperties` of them). A single row or a page typed that way (`row: PickValuesPath<typeof fields, FIELDS | 'id'>`) compiled in v1 and doesn't now, unless the names are fixed and the type has every field: pass the row in an array and take it out (`expandTypeFromDynamicPickPaths(fields, picked, [row], ['id'])[0]!`, with `!` because with `noUncheckedIndexedAccess` an element of an array can be `undefined`; for such a row or `null` (as `executeSelectNoneOrOne` gives), `row && expandTypeFromDynamicPickPaths(fields, picked, [row], ['id'])[0]!`), and give the page its `data` (`{ ...page, data: expandTypeFromDynamicPickPaths(fields, picked, page.data, ['id']) }`). A required column of the first level in the names always included must be in the list you passed to `dynamicPickPaths` too: pass the same list to both (see [Expanding result types from dynamic picks](../../dynamic/helper-types/picks.md#expanding-result-types-from-dynamic-picks)).

**A constant in a group by or an order by.** `groupBy` and `orderBy` of a constant don't compile: a constant is the same in every row, so it doesn't change the groups nor the order. In v1 it was sent as a parameter: SQL Server rejected it, and on MariaDB and MySQL an integer was taken as the position of a column of the select. A constant is `const`, `optionalConst`, `true()`, `false()`, `pi()`, the current date and time, an operation of constants, and a fragment whose `${...}` are all constants or that has none (like `` sql`lower(first_name)` ``, which names its column only in its text); `groupBy('kind')` of a column of the select that is a constant doesn't compile either. Remove the constant from the `groupBy` or the `orderBy`: the groups and the order are the same. For a fragment that reads a column, pass the column in its `${...}` (`` sql`lower(${tCustomer.firstName})` ``); in an `orderBy`, a `rawFragment` is written as it is. A `groupBy` of only constants grouped every row in one group, and gave no row without rows; without it the query gives one row also without rows (an aggregate over no rows), so check the result when that matters.

```typescriptreact
// v1
.groupBy(connection.const(1, 'int'), tIssue.projectId)
.orderBy(connection.const(2, 'int'))
// v2
.groupBy(tIssue.projectId)
```

**`setIfSet` and `setIfHasValue` in an insert.** They only change a column that already has a value, so they no longer count as giving one to a required column: use `set`. The same holds for `setForAllIfSet` and `setForAllIfHasValue` and their `IfValue` forms.

**The result of an upsert that can end up with nothing to update.** After a conditional update of a conflict (`doUpdateSetIfValue`, `doUpdateDynamicSet`, `ignoreIfSet`, …), `returningLastInsertedId()` is `number | null`, and `executeInsertOne()` isn't offered (see [When nothing is left to update](../../queries/insert-on-conflict.md#when-nothing-is-left-to-update)).

**Result types:**

- `connection.average(...)` and `connection.averageDistinct(...)` always return `number`. Drop an annotation that says `bigint` or a type of yours.
- Nested projections go up to [5 levels](../../queries/complex-projections.md), counting the object passed to `select`.
- `in` and `notIn` of an optional column with a subquery are optional: selected, the property may be missing.
- `params()` of a query gives `unknown[]` instead of `any[]`: check a parameter before using it as a given type, or cast it.

### Type adapters and the transforms of the connection

`transformValueFromDB`, `transformValueToDB` and `transformPlaceholder` receive what they transform and a context: in a type adapter before `next`, `transformValueToDB(value, context, next)`, and in the connection at the end, `transformValueToDB(value, context)`. The type of the value is no longer an argument: it is in the context, as the original type, declared in the library, which never changes (`originalType`), and the type requested for the value (`requestedType`), by default the original one, by which the next type adapter and the conversion of the library decide. Both are the class of the type, not its name: where v1 compared `type === 'MyIntTypeName'`, compare the name of the type, `context.requestedType.type === 'MyIntTypeName'`, or the class itself, `context.requestedType === MyIntType` for a column declared with `MyIntType`, a class that extends `IntegersType<MyInt, 'MyIntTypeName'>`; a comparison of the class with a text doesn't compile. A type adapter written for v1 doesn't compile, and neither does an override of the connection that calls `super`: read the type from the context and pass the context on to `next` or `super`. When your rule changes the type, request the new one with `setRequestedType` before calling `next` or `super`, a built-in type by its name, like `setRequestedType('int')`, and one of yours by its class, like `setRequestedType(MyIntType)`: in `transformValueToDB` it is also the type the parameter is sent with (see [The original and the requested type](../../advanced/data-types/type-adapters.md#the-original-and-the-requested-type)):

In v1:

```typescriptreact
protected override transformValueToDB(value: unknown, type: string): unknown {
    if (type === 'MyIntTypeName') {
        return super.transformValueToDB(value, 'int');
    }
    return super.transformValueToDB(value, type);
}
```

In v2:

```ts
import type { TypeAdapterValueToDBContext } from "ts-sql-query"
class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    protected override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (context.originalType.type === 'MyIntTypeName') {
            context.setRequestedType('int')
            return super.transformValueToDB(value, context);
        }
        return super.transformValueToDB(value, context);
    }
}
```

`transformPlaceholder` no longer receives `forceTypeCast` nor the value sent: it is `transformPlaceholder(placeholder, context)` in the connection, with `next` at the end in a type adapter, the value sent is `context.valueSentToDB`, and it receives the placeholder as the query runner wrote it, with the cast when there is one. To decide whether the database must receive the type of a parameter, set `context.forceTypeCast` in `transformValueToDB`; an override that cast every parameter on PostgreSQL is no longer needed, the library gives the type where PostgreSQL needs it (see [The type of a parameter](../../databases/postgresql/index.md#the-type-of-a-parameter)).

A rule like this one, that only sends an integer of yours to `int`, is no longer needed: a custom type is converted as its family says (see [Custom types are converted as their family](#custom-types-are-converted-as-their-family)).

### Your own query runner, and the connection of the driver

- `queryRunner.execute(fn)` calls `fn` with one argument, the connection to run statements on: a function with two parameters doesn't compile. With postgres.js and mssql, `fn` received the pool or the client, and the transaction in that second argument ([docs](../../queries/transaction.md#using-the-drivers-connection-in-the-transaction)). `getCurrentNativeConnection()` returns the connection of the transaction, and `undefined` outside one.
- The query runner executes every query with one method, `executeQuery(queryType, query, params, context)`, instead of a method for each type of query: `queryRunner.executeSelectManyRows(sql, params)` is `queryRunner.executeQuery('selectManyRows', sql, params, connection.createQueryContext())`, `executeInsert(sql, params)` is `executeQuery('insert', sql, params, connection.createQueryContext())`, and so on with the names of `QueryType`. `params` is required: `[]` without any. The last argument is the context of the query: for SQL you write by hand, the one `createQueryContext()` of the connection gives, with the configuration of the connection. A query runner you used without a connection, like a check of the health of a pool, is given to a connection, whose `createQueryContext()` gives the context (a `MockQueryRunner` in your tests too). A query runner of your own that implements `QueryRunner` without extending one of the library also implements `addResultColumn(name, type, context)`, which declares a column of the result of SQL written by hand and returns its alias (see [SQL written by hand](../../advanced/running-queries/query-execution-metadata.md#sql-written-by-hand)).
- `isMocked`, `lowLevelTransactionManagementSupported`, `executeInTransactionCallsBeginAndCommit` and `nestedTransactionsSupported` are properties: `queryRunner.isMocked()` is `queryRunner.isMocked`.
- A class implementing `QueryRunner` implements `executeQuery`, declares those four as getters, and has to add `createRejectedPromise`, `getErrorReason` and `isSqlError`; its `createResolvedPromise` must adopt a promise it receives. A class extending `ManagedTransactionQueryRunner` or `SqlTransactionQueryRunner` (from `__UNSUPPORTED__`) gives `executeQueryReturning` and `executeMutation`, and inherits the rest. A class extending `AbstractPoolQueryRunner` (from `__UNSUPPORTED__`) gives, in place of `createQueryRunner` and `releaseQueryRunner`, `getConnection()`, which takes a connection of the pool, `queryRunnerOf(connection)`, the query runner over that connection, and `releaseConnection(connection)`, which gives it back; its two type arguments, optional, are the connection and that query runner (`AbstractPoolQueryRunner<PoolClient, PgQueryRunner>`). A class extending `InterceptorQueryRunner` only implements `onQuery`, `onQueryResult` and `onQueryError`. Each method that executes or adds to a query (`executeQuery`, `executeBeginTransaction`, `executeCommit`, `executeRollback`, `executeInTransaction`, `addParam`, `addOutParam`, `addResultColumn`) receives the context of the query last: a query runner of yours that calls another passes it on, and the compiler rejects the call without it.
- `MockQueryRunner`, `NoopQueryRunner`, `MySql2QueryRunner`, `MariaDBQueryRunner`, `MySql2PoolQueryRunner` and `MariaDBPoolQueryRunner` take no database: remove the second argument when it was the database (`new MockQueryRunner(fn, 'postgreSql')` is `new MockQueryRunner(fn)`, `new MySql2PoolQueryRunner(pool, 'mariaDB')` is `new MySql2PoolQueryRunner(pool)`); the connection that receives the query runner gives it its own. The other options of the mock and the noop are an object.
- `NoopQueryRunner` is a `MockQueryRunner` without a function, which gives empty results (`noopQueryExecutor`): `isMocked` is `true`, an error your code throws in a transaction reaches you as it is instead of wrapped in a `TsSqlQueryExecutionError`, and out parameters are only accepted on Oracle.
- `MockQueryRunner` no longer takes `isSqlError` in its options: extend it and override the method `isSqlError(error)` ([docs](../../configuration/query-runners/general-purpose/MockQueryRunner.md#errors-of-the-database)).
- `executeInTransaction(fn, ...)` no longer accepts a function returning an array, and `executeBeginTransaction`, `executeCommit`, `executeRollback` and `executeInTransaction` receive the options of the transaction and the context of the query at the end.
- To log or intercept queries, prefer [`InterceptorQueryRunner`](../../configuration/query-runners/general-purpose/InterceptorQueryRunner.md), which is public and needs no changes beyond the import of `QueryType`.
- `MockQueryRunner` no longer calls your function with `'isTransactionActive'`. A branch for that value doesn't compile: remove it.
- `addParam(params, value, type, context)` and `addOutParam(params, name, type, context)` receive the type of the value: its class, the name of a built-in or registered type, or `undefined` when it isn't known, and the context of the query. A call of yours, in SQL you write by hand, doesn't compile without them: pass the type of the value, which the query runner then sends as that type, or `undefined` to keep sending it as before, and the context from `createQueryContext()` of the connection, the same one you give to `executeQuery`; a query runner that wraps another passes both on. They return the placeholder as it is written in the SQL. Before it calls them, the library keeps in the context of the query what it knows of the parameter: the type it is sent with, the one requested for it, and whether the database must receive that type, so a query runner of your own reads it there (see [Get the type of each parameter](../../advanced/running-queries/query-execution-metadata.md#get-the-type-of-each-parameter)).
- `getQueryExecutionName`, `getQueryExecutionMetadata`, `getQueryExecutionStack`, `getFunctionExecutingQuery` and `isSelectPageCountQuery` are removed: the parameters no longer carry anything of the query. Read the context of the query, which the methods of an `InterceptorQueryRunner` receive as their last argument (`onQuery(queryType, query, params, context)`), and so do the functions of a logger and of a `MockQueryRunner`: `getQueryExecutionName(query, params)` is `context.executionName`, and the others `context.executionMetadata`, `context.executionStack`, `context.functionExecutingQuery` and `context.isSelectPageCount` (see [The context of a query](../../advanced/running-queries/query-execution-metadata.md)).
- The parameters a query runner, an interceptor, a logger and a mock receive are `readonly unknown[]`, and the result and the error `unknown`: a class or a logger that declares `params: any[]`, `result: any` or `error: any` keeps compiling, but a function of a logger or of a mock without annotations that reads a property of a parameter (`params[0].toFixed()`) or `error.message` doesn't: check the value first (`typeof params[0] === 'number'`, `error instanceof Error ? error.message : String(error)`). A function of a `MockQueryRunner` that annotates `params: any[]` doesn't compile: annotate it `readonly unknown[]`, or leave it without annotation.

## What to change although it compiles

Everything in this section compiles, and nothing warns you about it. Each item says when it applies to you and what to do, most dangerous first:

1. **`connection.transaction(() => [query1, query2])` commits after a failure**, and resolves. Rewrite it with `await`. [Transactions](#transactions).
2. **On an older database server, queries fail**, unless you declare its version. [The version of your database](#set-the-version-of-your-database).
3. **Oracle commits statements outside a transaction**, and on PostgreSQL and Oracle a nested transaction rejects. Remove your manual commits; don't nest, or allow it. [Transactions](#transactions).
4. **Your `catch` stops matching.** An error of your own crosses a transaction unwrapped, and the classes and messages are others. [Errors](#errors).
5. **A custom type without its conversion arrives converted.** Register its conversion if your code expects the value as the driver gives it. [Custom types are converted as their family](#custom-types-are-converted-as-their-family).
6. **Outside UTC, the dates and times move**, and the rows already written must be converted. [Dates and times in a process outside UTC](#dates-and-times-in-a-process-outside-utc).
7. **SQLite: a date or time stored as text stops matching** a value of another precision. Normalize the stored values. [SQLite: the precision of the dates and times as text](#sqlite-the-precision-of-the-dates-and-times-as-text).
8. **An old property in your connection class is ignored.** [Properties](#properties-of-the-connection-that-no-longer-exist).
9. **A query runner rejects a configuration, or ignores a setting of the driver.** [Query runners](#query-runners).
10. **`MockQueryRunner` throws outside a transaction.** [Tests with MockQueryRunner](#tests-with-mockqueryrunner).
11. **A method called on a query without using what it returns changes nothing.** A query is immutable: each method returns a new one. [A query is immutable](#a-query-is-immutable).
12. **The error of a `disallow…` method has other properties:** `disallowedIndex` is `disallowedRowIndex`, and `disallowedPropery` is `disallowedProperty`. [Errors](#errors).
13. **Oracle: a table or a column created quoted in lower case isn't found**, when its name is a word v1 quoted. [Quoted names](#oracle-the-names-created-quoted-in-lower-case).

### Set the version of your database

Every connection has one `compatibilityVersion`, and its default is the latest version of each database: the library emits the most modern SQL, whatever your server runs. **On an older server, queries that worked in v1 now fail**, until you declare the version. It is encoded as `major * 1_000_000 + minor * 1_000 + patch`, with the version number of the database, which on SQL Server and Oracle isn't the one in its name: SQL Server 2022 is the version 16.0, and Oracle 26ai is the 23.26.

<!-- doc-code-snippet-template: sqlserver -->
```ts
class DBConnection extends SqlServerConnection<'DBConnection'> {
    protected override compatibilityVersion = 16_000_000 // SQL Server 2022, whose version number is 16.0
}
```

| If your database is older than | Set `compatibilityVersion` to | What the default emits and it doesn't accept |
|---|---|---|
| [PostgreSQL](../../databases/postgresql/index.md#compatibility-version) 18 | `17_000_000` | `oldValues()` as `returning old.column` |
| [MySQL](../../databases/mysql/index.md#compatibility-version) 9 | `8_004_000` | An `in` of several times, for which MySQL 8 gives other rows with Bun SQL or with a subquery among them |
| MySQL 8.0.19 | `8_000_018` | `insert ... as _new_ on duplicate key update` |
| MySQL 8.0.17 | `8_000_016` | `cast(x as double)` in `.asDouble()`, `.divide(...)` and `average(...)` |
| MySQL 8.0 | `5_007_000` | `with`, which is then written inline in the `from` |
| [MariaDB](../../databases/mariadb/index.md#compatibility-version) 12.3 | `12_002_000` | `with` in an update or a delete that reads a select used as a view or a `Values` |
| MariaDB 10.5 | `10_004_000` | `insert ... returning` to read the last inserted id |
| MariaDB 10.4 | `10_003_000` | `cast(x as double)` in `.asDouble()`, `.divide(...)` and `average(...)` |
| MariaDB 10.3.3 | `10_003_002` | `value(column)` in `on duplicate key update` |
| [SQLite](../../databases/sqlite/index.md#compatibility-version) 3.42 | `3_041_000` | `unixepoch(x, 'subsec')` |
| SQLite 3.38 | `3_037_000` | `unixepoch(x)` |
| SQLite 3.35 | `3_034_000` | `insert ... returning` to read the last inserted id |
| SQLite 3.30 | `3_029_000` | `nulls first`, `nulls last` |
| [SQL Server](../../databases/sqlserver/versions.md#the-name-and-the-number-of-a-version) 2025 (17.0) | `16_000_000`, which is SQL Server 2022 | `current_date`, `json_arrayagg`, `json_object`, `substring` without a length |
| SQL Server 2022 (16.0) | `15_000_000`, which is SQL Server 2019 | `greatest`, `least` |
| [Oracle](../../databases/oracle/versions.md#the-name-and-the-number-of-a-version) 23ai (23.4) | `21_003_000`, which is Oracle 21c, or `19_000_000`, 19c | `Values` written with the `values` table constructor, `from` in an update, `using` in a delete |

This only chooses the syntax. The changes in values and transactions apply whatever the version.

### A query is immutable

Each method of a select, a delete, an update or an insert returns a new query and leaves the one it is called on as it was, so the same query can be the starting point of several, as when a function returns a query and each caller adds its own `where`, order, page or values. In v1 the methods changed the query they were called on and returned it. Code that calls a method on a query in a variable and doesn't use what it returns still compiles, and the change is lost:

```ts
const companyId: number | undefined = 1

const query = connection.deleteAllowingNoWhereFrom(tCustomer)
if (companyId !== undefined) {
    query.where(tCustomer.companyId.equals(companyId)) // v2: lost, the delete removes every row
}
await query.executeDelete()
```

Write the condition in the chain, with an `IfValue` method (`.where(tCustomer.companyId.equalsIfValue(companyId))`), or build it in a variable and give it to one `where`. A delete started with `deleteFrom`, or an update started with `update`, doesn't let you fall into this with the `where`: without it the query doesn't compile. The same happens in a select, where a lost `where` returns more rows than expected, and a lost `limit` or `orderBy` another page; and the values of an update or an insert can be lost this way too: `query.set(...)` without using what it returns.

### Transactions

**A function returning an array of queries no longer waits for them.** It was deprecated in v1.69.0. It still compiles, because a transaction now takes a function returning any value. So the array is the result: the transaction commits without waiting, and it resolves to an array of promises, even if one of them fails. In v1, a failure rolled back and rejected. Await each query inside an async function. Search your code for this form: a linter's promise rules, like `no-floating-promises` of typescript-eslint, find a forgotten `await` inside the function, but not this array.

```typescriptreact
// v1
const [updated, deleted] = await connection.transaction(() => [
    connection.update(tCustomer)...executeUpdate(),
    connection.deleteFrom(tCustomer)...executeDelete()
])
```

```ts
// v2
const [updated, deleted] = await connection.transaction(async () => {
    const updated = await connection.update(tCustomer)
        .set({ lastName: 'Smith' })
        .where(tCustomer.id.equals(1))
        .executeUpdate()
    const deleted = await connection.deleteFrom(tCustomer)
        .where(tCustomer.id.equals(2))
        .executeDelete()
    return [updated, deleted] as const
})
```

**Oracle: statements outside a transaction are committed.** v2 runs them with `autoCommit: true`. v1 passed no such option and the driver doesn't commit by default, so nothing committed them. If your code commits by hand after those statements, remove that. If you run a transaction of your own over that connection, use [`forUseInTransaction`](../../databases/oracle/query-runners/oracledb.md#inside-a-transaction-something-else-manages).

**PostgreSQL, Oracle: a nested transaction rejects** with `NESTED_TRANSACTION_NOT_SUPPORTED`. v1 sent a second begin on PostgreSQL, and on Oracle it only counted them; the inner commit committed everything. On PostgreSQL, you can keep them by creating the query runner with `allowNestedTransactions: true` ([docs](../../databases/postgresql/query-runners/pg.md)).

### Errors

**Review every `catch` that handled an error of the library.** Error management is new in v2: other classes, other messages and a different `cause`, so a `catch` written for v1 keeps compiling and stops matching. Rewrite it around `error.errorReason.reason`, as the [error management](../../api/error-management/overview.md) page explains:

| | v1 | v2 |
|---|---|---|
| Class | `ChainedError` or `Error` | [`TsSqlQueryExecutionError`, `TsSqlProcessingError`](../../api/error-management/overview.md), which extend `TsSqlError` and `Error` |
| What failed | Read the message, or the error of the driver | `error.errorReason.reason`, the same on every database |
| `error.message` | The message of the driver or the library | Starts with the reason. Read `errorReason`, don't parse the message |
| What a `disallow…` method refused | `error.disallowedPropery`; in an insert of several rows, `error.disallowedIndex` | `error.disallowedProperty`; [`error.disallowedRowIndex`](../../queries/insert.md#the-row-that-failed) |
| `error.cause` | The error of the driver; in a transaction, a `ChainedError` around it | The error of the driver, once |
| An error your code throws inside `connection.transaction(...)` | Wrapped: a `ChainedError` with yours in `cause` | Yours, as you threw it |

**A failure arrives through the promise.** The `execute*` methods, `transaction`, `commit` and `rollback` reject instead of throwing when they are called, also for a query that can't be built. With `await` inside a `try` nothing changes; a promise you ignore becomes an unhandled rejection ([docs](../../api/error-management/overview.md#how-each-error-arrives)).

The two to search for are comparisons with `error.message` and reads of `error.cause` around a transaction. If you only looked at the error of the driver, this is now one line for every database:

```ts
try {
    await connection.insertInto(tCustomer)
        .set({ firstName: 'John', lastName: 'Smith', companyId: 1 })
        .executeInsert()
} catch (error) {
    if (error instanceof TsSqlError
        && error.errorReason.reason === 'SQL_CONSTRAINT_VIOLATED'
        && error.errorReason.constraintType === 'unique') {
        // The customer already exists
    } else {
        throw error
    }
}
```

An error of your own crosses the transaction unchanged:

```typescriptreact
// v1
} catch (error) {
    if (error.cause instanceof OutOfStockError) { ... }
}
```

```ts
// v2
class OutOfStockError extends Error { }

try {
    await connection.transaction(async () => {
        throw new OutOfStockError()
    })
} catch (error) {
    if (error instanceof OutOfStockError) {
        // ...
    } else {
        throw error
    }
}
```

The errors the library raises itself have a reason instead of a message to compare with; [the list](../../api/error-management/library-raised-errors.md) has all of them:

| v1 message | Reason |
|---|---|
| `No result returned by the database` | `NO_RESULT` |
| `The update operation didn't update the minimum of ...`, and the same for insert and delete | `MINIMUM_ROWS_NOT_REACHED` |
| `The update operation updated more that the maximum of ...`, and the same for insert and delete | `MAXIMUM_ROWS_EXCEEDED` |
| `There is no open transaction` | `NOT_IN_TRANSACTION` |
| `Invalid int value received from the db: ...`, and the same for the other types | `INVALID_VALUE_RECEIVED_FROM_DATABASE` |

**A number too big now fails.** Reading an integer above `Number.MAX_SAFE_INTEGER` that the driver already rounded to a `number` rejects with `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`. v1 returned the rounded value. Declare the column `'bigint'`. On SQLite, enable the big integers of your driver too; the query runners of `mysql2`, `mariadb` and `oracledb` already receive them exact.

### Custom types are converted as their family

A `customInt`, `customDouble`, `customUuid`, `customLocalDate`, `customLocalTime` or `customLocalDateTime` whose conversion you didn't register was returned as the driver gave it, or as text from an array aggregate. Its class in v2 (`IntegersType`, `RealsType`, `UuidsType`, `LocalDatesType`, `LocalTimesType`, `LocalDateTimesType`) converts it as an `int`, a `double`, a `uuid` or the type of its date or time, whatever its type name, with the same checks: a number past `Number.MAX_SAFE_INTEGER` in an `IntegersType` is rejected, and an exact decimal kept as text in a `RealsType` becomes a `number` and loses the digits a `number` doesn't hold: make it a [`DecimalsType`](../../configuration/data-types.md#exact-decimals), which keeps every digit. On PostgreSQL, the parameter of these types gets the cast of that type where the library writes one, like `$1::float8` for a `RealsType`. On SQL Server, an `IntegersType` is bound as `int`, as an `int` is; a `customInt` was bound as `bigint`, so a value above 2,147,483,647 is now rejected by the database: give its class an SQL data type of 8 bytes. To keep a value as it comes, register its conversion: see [Your own types](../../advanced/data-types/own-data-types.md#its-conversions-a-type-adapter-in-the-class). An `EnumType`, an `EqualableType` and a `ComparableType` are not converted, as an `enum`, a `custom` and a `customComparable` weren't.

### Dates and times in a process outside UTC

v2 keeps every date and time of the database in UTC, whatever the zone of the process: the digits of a column without zone are the UTC getters of the `Date`, when it's read and when it's sent (see [Time zones](../../configuration/time-zones.md)). With the process in UTC the values don't change. With the process in another zone, on PostgreSQL, MySQL, MariaDB and Oracle:

- **What you read moves.** v1 gave a `localDateTime` of a column without zone and a `localTime` with the stored digits in their **local** getters with `pg`, `mysql2`, `mariadb` and `oracledb`; v2 gives them in their UTC getters. A `timestamp` holding `2024-01-14 12:30:00`, read in `Europe/Madrid`, was `2024-01-14T11:30:00.000Z`, and is `2024-01-14T12:30:00.000Z`. Replace `getHours()`, `getDate()` and the other local getters with `getUTCHours()`, `getUTCDate()`… where you read these values, and format them with `timeZone: 'UTC'`.
- **What you send moves.** Those drivers wrote a `Date` with its local getters; v2 writes its UTC getters. `new Date(2024, 0, 14, 9, 15)`, built in Madrid, was stored as `09:15` and is now stored as `08:15`. Build the values with `Date.UTC(...)`.
- **The rows already written are not converted.** A v1 application that ran outside UTC, with those drivers, wrote the wall clocks of its zone, and v2 reads them as UTC: each value comes out shifted by the offset of that zone, which with summer time is one amount in winter and another in summer. Convert the stored values to UTC once, before v2 writes new ones. On PostgreSQL, for a `timestamp` written from `Europe/Madrid`:

    ```sql
    update release set signed_off_at = (signed_off_at at time zone 'Europe/Madrid') at time zone 'UTC';
    ```

    `2024-01-14 10:30:00` becomes `2024-01-14 09:30:00`, and `2024-07-14 14:30:00` becomes `2024-07-14 12:30:00`. If you can't convert them, read and write that column through a [type adapter](../../advanced/data-types/type-adapters.md) on a `LocalDateTimesType` of yours.
- **A query runner can reject the connection**, when it's created: `oracledb` needs the environment variable `ORA_SDTZ` set to UTC (or not set, with the process in UTC), or to the `databaseTimeZone` you declare, `pg` and postgres.js a session `TimeZone` in the zone of the database (UTC, or the `databaseTimeZone` you declare) if their configuration sets one, and `mssql` a pool without `useUTC: false` (see [Query runners](#query-runners)).
- **MySQL and MariaDB `TIMESTAMP`** and Oracle `TIMESTAMP WITH LOCAL TIME ZONE` are converted with the zone of the database session, which must be in UTC.

A column with zone, like `timestamptz` or `datetimeoffset`, keeps its instant, as in v1. On SQLite the strategy of dates decides, and with the default one you don't have to change your getters: see [SQLite: the zone of the dates and times](#sqlite-the-zone-of-the-dates-and-times).

Running the application in UTC (`TZ=UTC`) needs neither `ORA_SDTZ` nor `useUTC`, and is still the advice.

### Oracle: the date of a time of the day

Oracle has no type of a time alone, and a `localTime` is kept in a `TIMESTAMP` or a `DATE` on one date. v1 kept it on 1970-01-01; v2 keeps it on 1972-01-01, the date of `dateOfStoredTimes`. A time v1 wrote is read as it was, but a comparison with a value of v2 doesn't match it, and an order puts it before the ones v2 writes. If your database has times written by v1, or by another program on 1970-01-01, keep that date:

<!-- doc-code-snippet-template: oracle -->
```ts
class DBConnection extends OracleConnection<'DBConnection'> {
    protected override dateOfStoredTimes = '1970-01-01'
}
```

### Oracle: the functions of the uuids

v1 kept a uuid in a `RAW(16)` with the functions `uuid_to_raw` and `raw_to_uuid` of your database (its default strategy, `'custom-functions'`). In v2 the default strategy, `'built-in'`, calls `UUID_TO_RAW` and `RAW_TO_UUID`, the functions Oracle has from 23.9, which take version 4 uuids only; `'custom-functions'` calls `tsq_uuid_to_raw` and `tsq_raw_to_uuid`. If your uuids aren't version 4, or your functions reorder their bytes, choose `'custom-functions'` and create `tsq_uuid_to_raw` and `tsq_raw_to_uuid` that keep them as your `uuid_to_raw` and `raw_to_uuid` did, so the uuids you have are read as they were: the example of v1 for UUID v1 is [`tsq-uuid-functions-time-first.sql`](../../databases/oracle/functions/tsq-uuid-functions-time-first.sql), and the one that kept the bytes as they are, [`tsq-uuid-functions.sql`](../../databases/oracle/functions/tsq-uuid-functions.sql):

<!-- doc-code-snippet-template: oracle -->
```ts
class DBConnection extends OracleConnection<'DBConnection'> {
    protected override uuidStrategy = 'custom-functions' as const
}
```

### Oracle: the names created quoted in lower case

v1 quoted some words that Oracle accepts as a name, like `plan` or `body`; v2 doesn't. A table or a column created quoted, in lower case, with one of them is then looked up in upper case, and Oracle doesn't find it. Declare it with its quotes, `this.column('"plan"', 'string')` (see [Quoting identifiers](../../configuration/connection.md#quoting-identifiers)).

### SQLite: the zone of the dates and times

On SQLite the [strategy of dates](../../databases/sqlite/index.md#the-date-functions-and-the-time-zone) (`getDateTimeFormat`) decides the zone, as in v1:

- **With a `localdate` strategy, the default**, a `localDateTime` and a `localTime` are still in the zone of the application. Go on reading them with `getHours()`, `getDate()` and the other local getters, and building them with `new Date(2024, 0, 14, 9, 15)`: don't change them to the `getUTC…` ones, as you do on the other databases.
- **With a `UTC`, Julian day or Unix time strategy**, the rule is the one of v2 on every database: read them with the UTC getters.

You don't have to change the strategy. Do it if your code also runs on another database, or if you need exact instants: a `localdate` text [loses the hour that repeats](../../databases/sqlite/index.md#the-limits-of-localdate) when the summer time ends. Then convert the rows once, with the zone of the application that wrote them, and before v2 writes new ones. The `sqlite3` command line takes the zone from `TZ`: `TZ=Europe/Madrid sqlite3 app.db < convert.sql`.

```sql
-- A localDateTime or an instant, to 'UTC milliseconds as text': 2024-07-14 14:30:00 becomes 2024-07-14 12:30:00.000
update release set signed_off_at = strftime('%Y-%m-%d %H:%M:%f', signed_off_at, 'utc');

-- To 'UTC seconds as text'
update release set signed_off_at = datetime(signed_off_at, 'utc');

-- To 'Unix time milliseconds as integer', in a column of type integer (from SQLite 3.42)
update release set signed_off_at = cast(round(unixepoch(signed_off_at, 'utc', 'subsec') * 1000) as integer);

-- To 'Julian day as real number', in a column of type real
update release set signed_off_at = julianday(signed_off_at, 'utc');
```

For the other `UTC` strategies, change the format of the first one: `'%Y-%m-%dT%H:%M:%fZ'` is `UTC milliseconds as text using T separator and Z timezone`.

- **A statement run twice moves the values twice**: run it in a transaction, and check some rows before you commit.
- **The hour that repeats can move an hour**: the text doesn't say which of its two times it was, and SQLite takes one of them.
- **A `localDate` is a calendar day**: its text is the same in every text strategy. To a number, convert it without `'utc'`: `unixepoch(released_on)`, times 1000 for milliseconds, or `julianday(released_on)`.
- **A `localTime` has no day**, so there is no offset to convert it with. Leave its text as it is: `09:15:00` is still a quarter past nine, now in `getUTCHours()` and `getUTCMinutes()`. Add a `Z` for a strategy with it; to a number, convert it without `'utc'`: `unixepoch('1970-01-01 ' || cutoff_time)`, times 1000 for milliseconds, or `julianday('1970-01-01 ' || cutoff_time) - julianday('1970-01-01')`. Or leave the times in the strategy they have, with a `getDateTimeFormat` that gives it for `'time'`.

### SQLite: the precision of the dates and times as text

Each strategy of `getDateTimeFormat` as text now says its precision, and the old names don't compile: `'localdate as text'` becomes `'localdate seconds as text'` or `'localdate milliseconds as text'`, `'UTC as text using T separator'` becomes `'UTC seconds as text using T separator'` or `'UTC milliseconds as text using T separator'`, and so on. If you didn't override `getDateTimeFormat`, the default is now `'localdate milliseconds as text'`.

In v1, a time or a date time had three decimals only when its milliseconds weren't 0, and `currentTime()` and `currentTimestamp()` had none. Now a strategy writes every value with the same width:

| Strategy | v1 wrote | Now |
|---|---|---|
| `milliseconds` | `10:00:00` and `10:00:00.500` | `10:00:00.000` and `10:00:00.500` |
| `seconds` | `10:00:00` and `10:00:00.500` | `10:00:00` and `10:00:00`: the milliseconds are dropped |

Reading isn't affected: every text gives the same `Date` as before. But these values are compared as text, and the rows you already have keep their text until you change it. With `milliseconds`, `equals` with a value without milliseconds doesn't find a row stored as `10:00:00`, with no error. Normalize each column of a `localDateTime` or a `localTime` with the statement for the strategy you choose. They leave the rows with a null as they are, and running them again changes nothing.

Run them once for each column, with the name of your table instead of `my_table` and the name of the column instead of `my_column`.

To `milliseconds`, without losing anything:

```sql
-- A date time: 2024-01-14 10:00:00 becomes 2024-01-14 10:00:00.000
update my_table set my_column = my_column || '.000' where length(my_column) = 19;

-- A date time with Z: 2024-01-14 10:00:00Z becomes 2024-01-14 10:00:00.000Z
update my_table set my_column = substr(my_column, 1, 19) || '.000Z' where length(my_column) = 20;

-- A time: 10:00:00 becomes 10:00:00.000
update my_table set my_column = my_column || '.000' where length(my_column) = 8;

-- A time with Z: 10:00:00Z becomes 10:00:00.000Z
update my_table set my_column = substr(my_column, 1, 8) || '.000Z' where length(my_column) = 9;
```

To `seconds`, dropping the milliseconds:

```sql
-- A date time: 2024-01-14 10:00:00.500 becomes 2024-01-14 10:00:00
update my_table set my_column = substr(my_column, 1, 19) where length(my_column) > 19;

-- A date time with Z: 2024-01-14 10:00:00.500Z becomes 2024-01-14 10:00:00Z
update my_table set my_column = substr(my_column, 1, 19) || 'Z' where length(my_column) > 20;

-- A time: 10:00:00.500 becomes 10:00:00
update my_table set my_column = substr(my_column, 1, 8) where length(my_column) > 8;

-- A time with Z: 10:00:00.500Z becomes 10:00:00Z
update my_table set my_column = substr(my_column, 1, 8) || 'Z' where length(my_column) > 9;
```

The same statements work with the space and with the `T` separator. Columns with a `localDate` don't change, and neither do the numeric strategies. If the schema or a trigger writes the value, like a `default current_timestamp`, use the expression of your strategy: see [Values generated by the database](../../databases/sqlite/index.md#values-generated-by-the-database).

Choose `seconds` if other code writes in those columns with SQLite's own functions, which have no decimals: `UTC seconds as text` is the text of `current_timestamp`.

### Properties of the connection that no longer exist

A property left in your connection class still compiles and does nothing, unless you wrote `override` on it. Search for these:

| v1 | v2 |
|---|---|
| `MySqlConnection.compatibilityMode = true` | `compatibilityVersion = 5_007_000` |
| `MariaDBConnection.alwaysUseReturningClauseWhenInsert` | Remove it: `returning` is the default. In a database older than 10.5, `compatibilityVersion = 10_004_000` |
| `SqliteConnection.compatibilityMode` | Remove it: the default was `true`, and now it is the modern SQL. In an old SQLite, `compatibilityVersion` from the table above |
| `insesitiveCollation` | `insensitiveCollation` (`insesitiveCollation` is deprecated since v1.68.0, 14 Jun 2026). Left as it is, the case-insensitive operations lose your collation |

### Query runners

- **`MssqlPoolQueryRunner` no longer has `predefinedTypes`.** A subclass that assigned it to bind a type with another type of mssql now has no effect, and one that read it doesn't compile: give the type in [`driverTypeOf`](../../databases/sqlserver/query-runners/mssql.md#the-type-of-the-parameters), or override `getType(params, index)`.
- `ConsoleLogQueryRunner`: `logResults: true` logged no results and `false` logged them, the other way round. Now `true` logs them: swap the value you pass.
- **`BetterSqlite3QueryRunner` no longer forces `safeIntegers(true)`.** Integers come as `number`, and above the safe range [they fail](#errors). To read them as `bigint`, enable `safeIntegers` in the database ([docs](../../databases/sqlite/query-runners/better-sqlite3.md)).
- **Some configurations of the driver are rejected** when the query runner is created, with `INVALID_CONFIGURATION`: `pg` with `binary: true`; postgres.js with a `transform` of the results, or with `infer: true` outside UTC; `mssql` with `camelCaseColumns` or `columnNameReplacer`, with a `textsize` below the default of tedious, or with `useUTC: false` outside UTC; `oracledb` without `ORA_SDTZ` set to the zone of the database (UTC, or the `databaseTimeZone` you declare) when the process or the database isn't in UTC. See the *Connection requirements* of each query runner, like [oracledb](../../databases/oracle/query-runners/oracledb.md#connection-requirements).
- **The settings of the driver that change a value no longer apply to the queries of the library**: the parsers of `date` and `timestamp` of `pg`; `dateStrings`, `supportBigNumbers`, `typeCast`, `rowsAsArray`, `decimalNumbers` and `timezone` of `mysql2`; `typeCast`, `rowsAsArray`, `metaAsArray`, `nestTables`, `dateStrings`, `decimalAsNumber`, `bigIntAsNumber` and `insertIdAsNumber` of `mariadb`; `arrayRowMode` of `mssql`; the global `fetchTypeHandler`, `fetchAsString`, `fetchAsBuffer` and `maxRows` of `oracledb`. They still apply to your own queries through the driver. If you used one to shape what the library returned, use a [type of yours](../../advanced/data-types/own-data-types.md) with its conversion instead. The `supportBigNumbers` of `mysql2` and the global `fetchTypeHandler` of `oracledb` that the docs recommended for large integers are no longer needed.
- **Oracle: a `boolean` parameter of a procedure is bound as a PL/SQL `BOOLEAN`.** A procedure with a `NUMBER` parameter that you called with a `boolean` value fails with `PLS-00306`: give it an `int` (`this.const(flag ? 1 : 0, 'int')`) ([docs](../../databases/oracle/query-runners/oracledb.md#procedures-with-a-boolean-parameter)).
- **A date or a time outside the calendar is rejected when it's read**, like `2024-02-30` that MySQL keeps with `ALLOW_INVALID_DATES`, or `24:00:00`: before, it became another day ([docs](../../configuration/dates-as-date.md#a-value-outside-the-calendar)).
- **SQL given straight to a query runner** must use the placeholders of the library. Oracle binds by name, so a placeholder is named after the index of its value (`:0`, `:1`). `BetterSqlite3QueryRunner` numbers them (`?1`, `?2`), and doesn't bind a bare `?`.

### Tests with MockQueryRunner

`MockQueryRunner` now follows the transactions like a real driver: `commit`, `rollback`, `getTransactionMetadata()` and the deferred functions outside a transaction throw `NOT_IN_TRANSACTION`. Wrap those calls in a transaction ([docs](../../configuration/query-runners/general-purpose/MockQueryRunner.md#transactions)). A nested transaction still works there, so a mock doesn't show the rejection a real query runner gives.
