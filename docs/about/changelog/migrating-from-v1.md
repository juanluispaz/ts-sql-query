# Migrating from v1

This page lists what you have to change in an application that runs on `ts-sql-query` v1. What changes by itself, like the results of v1 that were wrong and are now right, is in [Behavior changes from v1](behavior-changes-from-v1.md).

Work through it in this order:

1. Update to v1.69.0, the last version of v1, and fix its deprecation warnings: much of what stops compiling in v2 is deprecated there.
2. [Update the packaging and the imports](#packaging-and-imports).
3. [Fix what stops compiling](#what-stops-compiling): the compiler points at each place.
4. [Do what is needed although it compiles](#what-to-change-although-it-compiles): nothing warns you about these. Start by setting [the version of your database](#set-the-version-of-your-database).
5. If you wrote a type adapter, overrode a transform of the connection, wrote a query runner, ran SQL through one, or use `expandTypeFromDynamicPickPaths`, read [If you extended the library](#if-you-extended-the-library).
6. Read [Behavior changes from v1](behavior-changes-from-v1.md), and update your test snapshots and log searches: the SQL text changes in many places.

## Packaging and imports

- **ESM only.** The CommonJS build is gone. Move your application to ESM, or load the library with a dynamic `import()`.
- **Node.js 22 or newer** (or [Bun](../../index.md)).
- **TypeScript 7 or newer**, with `moduleResolution` `"node16"`, `"nodenext"` or `"bundler"`.
- **Dependencies.** `chained-error` and `ts-extended-types` are gone: remove any import of them from your code. The page of each query runner ([pg](../../databases/postgresql/query-runners/pg.md), for example) says which driver versions it is tested on: check yours before updating.
- **The paths of v1 keep working**, until the next major version. Each name they export is marked deprecated, and your editor shows the path to import it from now ([all the paths](../../index.md#install)):

    | v1 path | v2 path |
    |---|---|
    | `ts-sql-query/Connection`, `Table`, `View`, `TypeAdapter`, `Values`, `dynamicCondition`, `extras/types`, `extras/utils`, `expressions/dynamicConditionUsingFilters`, `utils/PromiseProvider` | `ts-sql-query` |
    | `ts-sql-query/connections/PostgreSqlConnection`, `MySqlConnection`, ... | The path of the database: `ts-sql-query/postgresql`, `ts-sql-query/mysql`, ... |
    | `ts-sql-query/connections/SqliteConfiguration` | `ts-sql-query/sqlite` |
    | `ts-sql-query/queryRunners/PgPoolQueryRunner`, `MySql2QueryRunner`, ... | The path of the database and the driver: `ts-sql-query/postgresql/pg`, `ts-sql-query/mysql/mysql2` (or `ts-sql-query/mariadb/mysql2`), ... |
    | `ts-sql-query/queryRunners/MockQueryRunner`, `NoopQueryRunner`, `ConsoleLogQueryRunner`, `InterceptorQueryRunner`, `LoggingQueryRunner`, `QueryRunner` | `ts-sql-query` |
    | `ts-sql-query/queryRunners/ConsoleLogNoopQueryRunner` | Write `new ConsoleLogQueryRunner(new NoopQueryRunner(config))`, from `ts-sql-query` |
    | `ts-sql-query/extras/IDEncrypter` | None. It stays there, deprecated, only to read the ids you already published: they can be forged, so use [another way](../../advanced/id-manipulation.md) for the new ones |

- **The rest can't be imported**: it fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. `__UNSUPPORTED__` reaches the internals of the library, with no stability guarantee:

    | v1 import | v2 |
    |---|---|
    | `ts-sql-query/connections/AbstractConnection`, `AbstractAdvancedConnection`, `Abstract<database>Connection` | Extend the connection of your database, like `PostgreSqlConnection` |
    | `ts-sql-query/connections/NoopDBConnection`, and `'noopDB'` of `DatabaseType` | Extend the connection of your database, and give it a `NoopQueryRunner` or a `MockQueryRunner`, from `ts-sql-query` |
    | `ts-sql-query/queryRunners/AbstractQueryRunner`, `AbstractPoolQueryRunner`, `ChainedQueryRunner`, `SqlTransactionQueryRunner`, `ManagedTransactionQueryRunner` | `ts-sql-query/__UNSUPPORTED__/queryRunners/...` |
    | `ts-sql-query/queryRunners/ManagedTransactionPoolQueryRunner` | `AbstractPoolQueryRunner`, from `ts-sql-query/__UNSUPPORTED__/queryRunners/AbstractPoolQueryRunner` |
    | `ts-sql-query/queryRunners/PromiseBasedQueryRunner`, `PromiseBasedWithSqlTransactionQueryRunner`, `PromiseBasedPoolQueryRunner`, `PromiseBasedAbstractQueryRunner`, `OracleUtils` | Removed. Extend `ManagedTransactionQueryRunner`, `SqlTransactionQueryRunner` or `AbstractPoolQueryRunner`, from `__UNSUPPORTED__`; see [your own query runner](#your-own-query-runner-and-the-connection-of-the-driver) |
    | `ts-sql-query/expressions/*`, `utils/*`, `internal/*`, `queryBuilders/*`, `sqlBuilders/*`, except the two modules above | `ts-sql-query/__UNSUPPORTED__/<its path in src>`: the paths are not those of v1 |
    | `ts-sql-query/typeMarks/*`, `ts-sql-query/databases` | Removed |

## What stops compiling

The compiler finds all of these. This section is what to write instead.

### Renamed

Each row is also its `IfValue` form, where there is one.

| v1 | v2 | Deprecated since |
|---|---|---|
| `.smaller(...)` | `.lessThan(...)` | v1.15.0, Oct 2021 |
| `.larger(...)` | `.greaterThan(...)` | v1.15.0, Oct 2021 |
| `.smallAs(...)` | `.lessOrEqual(...)` | v1.15.0, Oct 2021 |
| `.largeAs(...)` | `.greaterOrEqual(...)` | v1.15.0, Oct 2021 |
| `.lessOrEquals(...)` | `.lessOrEqual(...)` | v1.68.0, Jun 2026 |
| `.greaterOrEquals(...)` | `.greaterOrEqual(...)` | v1.68.0, Jun 2026 |
| `.substract(...)` | `.subtract(...)` | v1.68.0, Jun 2026 |
| `.mod(...)` | `.modulo(...)` | v1.15.0, Oct 2021 |
| `.lower()`, `.upper()` | `.toLowerCase()`, `.toUpperCase()` | v1.15.0, Oct 2021 |
| `.ltrim()`, `.rtrim()` | `.trimLeft()`, `.trimRight()` | v1.15.0, Oct 2021 |
| `.replace(...)` | `.replaceAll(...)` | v1.22.0, Oct 2021 |
| `mergeType(...)` | `connection.dynamicBooleanExpressionUsing(...)` | v1.61.0, Mar 2024 |
| `PickValuesPathWitAllProperties`, `PickValuesPathWitAllPropertiesProjectedAsNullable` | `PickValuesPathWithAllProperties`, `PickValuesPathWithAllPropertiesProjectedAsNullable` | v1.69.0 |
| `QueryExecutor` from `MockQueryRunner` | `MockQueryExecutor`, from `ts-sql-query` | v1.69.0 |
| `QueryType` from `MockQueryRunner`, `InterceptorQueryRunner` or `LoggingQueryRunner` | `QueryType`, from `ts-sql-query` | |
| `TyeSafeConnection`, `TyeUnsafeConnection`, `TypeSafeDynamicCondition` | `Connection`, `DynamicCondition`, from `ts-sql-query` | v1.69.0 |
| `queryRunner.getCurrentNativeTransaction()` | `queryRunner.getCurrentNativeConnection()`, which gives the connection of the transaction on every query runner; in v1, most gave `undefined` | |

The types in this table keep compiling, deprecated, when you import them from their path of v1.

### The rules of a dynamic condition

The rules of a [dynamic condition](../../dynamic/helper-types/conditions.md) were renamed like the methods: `smaller`, `larger`, `smallAs`, `largeAs`, `lessOrEquals`, `greaterOrEquals` and their `IfValue` forms. Until v1.68.0 the last two were the only names of their rules, so your filters are likely to use them.

A filter written in your code with an old name doesn't compile: write the new one. A filter that comes as data, like the JSON of a request, keeps working: `withValues` applies an old name as its new one.

### Removed connections and query runners

| v1 | v2 | Deprecated since |
|---|---|---|
| `TypeSafePostgreSqlConnection`, `TypeSafeMySqlConnection`, ... | The connection without the prefix, like `PostgreSqlConnection`. Values are plain `number`, `string` and `Date`, not the types of `ts-extended-types` | v1.60.0, Feb 2024 |
| `AnyDBQueryRunner`, `AnyDBPoolQueryRunner`, `LoopBackQueryRunner` | The query runner of your driver | v1.54.0, Jun 2023 |
| `MsNodeSqlV8QueryRunner`, `TediousQueryRunner`, `TediousPoolQueryRunner` | [`MssqlPoolQueryRunner`](../../databases/sqlserver/query-runners/mssql.md) | v1.60.0, Feb 2024 |
| `MySqlQueryRunner`, `MySqlPoolQueryRunner` | [`MySql2QueryRunner`, `MySql2PoolQueryRunner`](../../databases/mysql/query-runners/mysql2.md) | v1.66.0, Jun 2025 |
| `SqliteQueryRunner`, `Sqlite3QueryRunner` | [`BetterSqlite3QueryRunner`](../../databases/sqlite/query-runners/better-sqlite3.md), [`NodeSqliteQueryRunner`](../../databases/sqlite/query-runners/node_sqlite.md), [`BunSqliteQueryRunner`](../../databases/sqlite/query-runners/bun_sqlite.md) on Bun, or [`Sqlite3WasmOO1QueryRunner`](../../databases/sqlite/query-runners/sqlite-wasm-OO1.md) | v1.66.0, Jun 2025; v1.69.0 |
| `PrismaQueryRunner` | On PostgreSQL, the `pg` query runners, which can [share the pool and the transaction with Prisma](../../configuration/query-runners/combining-with-another-library.md#example-prisma). On other databases there is no replacement that shares them | v1.69.0 |

### Removed features

| v1 | v2 | Deprecated since |
|---|---|---|
| `compose`, `composeDeletingInternalProperty`, `composeDeletingExternalProperty`, `withOne`, `withMany`, ... `split`, `splitOptional`, `splitRequired`, `guidedSplitOptional`, `guidedSplitRequired`, and `mapForGuidedSplit`, `prefixCapitalized`, `prefixDotted`, `prefixMapFor...` | [Complex projections](../../queries/complex-projections.md) or [aggregate as an object array](../../queries/aggregate-as-object-array.md) | v1.61.0, Mar 2024 |
| Columns `'stringInt'`, `'stringDouble'`, `.asStringInt()`, `.asStringDouble()` | `'bigint'`, or a class of yours that extends [`IntegersType` or `RealsType`](../../advanced/data-types/own-data-types.md#the-families); `.asInt()`, `.asBigint()`, `.asDouble()` | v1.60.0, Feb 2024 |
| `__sqlBuilder` of the connection, read in your connection class | Nothing: it was internal | |

### The conditions of a query

`where`, `on` and `having` can be called several times, and the conditions are joined with `and`. The `and(...)` and `or(...)` that continued them are gone, and so are `dynamicWhere()`, `dynamicOn()` and `dynamicHaving()`. This holds in a select, an update, a delete and the conflict of an insert. The SQL is the same.

| v1 | v2 |
|---|---|
| `.where(a).and(b)`, `.on(a).and(b)`, `.having(a).and(b)` | `.where(a).where(b)`, `.on(a).on(b)`, `.having(a).having(b)` |
| `.where(a).or(b)` | `.where(a.or(b))` |
| `.where(a).or(b).and(c)` | `.where(a.or(b).and(c))` |
| `.dynamicWhere()` or `.dynamicOn()`, with `and`/`or` added in `if`s | A [condition built in a variable](../../dynamic/going-further/building-conditions.md#a-condition-in-a-variable), given to `.where(condition)` or `.on(condition)` |
| `.dynamicHaving()` with `and`/`or` added in `if`s | A condition built in a variable with [`dynamicHavingExpressionUsing`](../../dynamic/going-further/building-conditions.md#the-condition-of-a-having), given to `.having(condition)` |
| `.dynamicOn()` with nothing added | The join without `on` |

### Custom types are classes

A custom type isn't given by names any more (`'customInt', 'Name'`): it is a class of the family of what its values can do. The family makes it with `of`, with your TypeScript type and its name:

```typescriptreact
import { EqualableType } from 'ts-sql-query'

// v1
this.column<RgbColor, 'RgbColor'>('ColumnName', 'custom', 'RgbColor')
// v2
this.column('ColumnName', EqualableType.of<RgbColor, 'RgbColor'>('RgbColor'))
```

This applies to columns, constants, fragments, arguments, function results and sequences. The families are exported by `ts-sql-query`:

| v1 | v2 |
|---|---|
| `'customInt', 'Name'` | `IntegersType.of<T, 'Name'>('Name')` |
| `'customDouble', 'Name'` | `RealsType.of<T, 'Name'>('Name')` |
| `'customUuid', 'Name'` | `UuidsType.of<T, 'Name'>('Name')` |
| `'customLocalDate', 'Name'` | `LocalDatesType.of<T, 'Name'>('Name')` |
| `'customLocalTime', 'Name'` | `LocalTimesType.of<T, 'Name'>('Name')` |
| `'customLocalDateTime', 'Name'` | `LocalDateTimesType.of<T, 'Name'>('Name')` |
| `'enum', 'Name'` | `EnumType.of<T, 'Name'>('Name', null)`: with its list of values instead of `null`, any other value is rejected |
| `'custom', 'Name'` | `EqualableType.of<T, 'Name'>('Name')` |
| `'customComparable', 'Name'` | `ComparableType.of<T, 'Name'>('Name')` |

A type used in many places can be [a class you declare once](../../advanced/data-types/own-data-types.md). Its values are now converted too, which nothing warns you about: see [Custom types are converted as their family](#custom-types-are-converted-as-their-family).

In a dynamic condition, imported from `ts-sql-query`, the types of the fields and of their filters follow:

| v1 | v2 |
|---|---|
| `DynamicCondition<{ total: ['customDouble', Money] }>` | `DynamicCondition<{ total: MoneyType }>` |
| `CustomIntFilter<T>`, `CustomDoubleFilter<T>`, `CustomUuidFilter<T>` and the ones of the custom dates | `FilterOf<MoneyType>`, with the class of the type. The text operators of a uuid take a `string` |
| `NumberFilter`, `StringFilter`, `ComparableFilter<T>`, ... | `FilterOf<IntType>`, `FilterOf<StringType>`, ...: `FilterOf` with the data type of the field |

Imported from the paths of v1, the old forms keep compiling, deprecated.

### Types that now reject what compiled

These compiled in v1 and ran. The compiler also rejects now [queries that the database always rejected](behavior-changes-from-v1.md#queries-that-never-worked-no-longer-compile).

**A JavaScript value that can be `null` or `undefined`**, in an operation of a column: the comparison with `null` silently matched nothing. Use the `IfValue` variant, or see [how to compare against a null value](../limitations.md#how-to-compare-against-a-null-or-undefined-value).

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

**A select with an aggregate and a column of a table, without a group by.** SQLite and MariaDB ran it, with the value of any row of the group. [Group by the column](../../queries/aggregate-and-group-by.md#grouping-by-every-non-aggregated-column), or take any value of the group with [`anyValue`](../../queries/aggregate-and-group-by.md#any-value-of-the-group):

```ts
const customersPerCompany = await connection.selectFrom(tCustomer)
    .select({
        companyId: tCustomer.companyId,
        customerCount: connection.count(tCustomer.id)
    })
    .groupByNonAggregatedColumns()
    .executeSelectMany()
```

**A constant in `groupBy` or `orderBy`.** Remove it: it is the same in every row, so it changes neither the groups nor the order. Only a `groupBy` of nothing but constants is different: it gave no row over an empty table, and without it the query gives one. A fragment without a column in its `${...}` counts as a constant too: pass the column there, `` sql`lower(${tCustomer.firstName})` ``, or order by a [`rawFragment`](../../queries/sql-fragments.md#ordering-by-a-fragment).

**An object of a left join with a value about the missing row**, like `isNull()`, `valueWhenNull(...)` or `count`: the other columns are now optional in it. See [The object of a left join that finds no row](#the-object-of-a-left-join-that-finds-no-row).

**An object made with the columns of a view** (`forUseInQueryAs`) that has a left join, or a column marked with `asRequiredInOptionalObject()`. The columns keep that outside the view, so the object can now be optional: check that it exists, `row.x?.c`. See [Left joins and objects in the view](../../queries/cte-subqueries.md#left-joins-and-objects-in-the-view).

**The rows given to `expandTypeFromDynamicPickPaths`**: see [Dynamic picks](#dynamic-picks).

**The rest:**

| What doesn't compile | What to write |
|---|---|
| `ceil()`, `floor()` and `round()` of a `bigint` or an integer of yours | Remove the call: the value is already an integer |
| A `double` of the query in `limit` or `offset` | Convert it with `asInt()`; a value that [refers to no table and is never null](../../queries/select.md) compiles |
| `executeInsertOne()` on a multi-row insert with `onConflictDoNothing()` | `executeInsert()`: the conflict can skip every row |
| `executeInsertOne()` after a conditional update of a conflict (`doUpdateSetIfValue`, `doUpdateDynamicSet`, `ignoreIfSet`, ...) | `executeInsert()`. And `returningLastInsertedId()` is `number \| null` ([docs](../../queries/insert-on-conflict.md#when-nothing-is-left-to-update)) |
| A required column of an insert given with `setIfSet`, `setIfHasValue`, `setForAllIfSet`, `setForAllIfHasValue` or their `IfValue` forms | `set`: those only change a column that already has a value |
| `connection.average(...)` or `averageDistinct(...)` as a `bigint` or a type of yours | It is always a `number`: drop the annotation |
| `in` or `notIn` of an optional column with a subquery, read as required | It is optional: selected, the property may be missing |
| A nested projection of more than [5 levels](../../queries/complex-projections.md) | Split it |
| `not`, `and` and `or` of a dynamic condition, [nested more than 10 filters deep](../../dynamic/caller-decides/filters.md#how-deep-a-filter-goes) | Build the inner part in a variable typed `DynamicCondition` |
| `params()` of a query, used as `any[]` | It is `unknown[]`: check or cast each parameter |

## What to change although it compiles

Nothing warns you about these. The most dangerous first:

1. **`connection.transaction(() => [query1, query2])` commits after a failure**: [Transactions](#transactions).
2. **`query.where(...)` without using what it returns changes nothing**, and a delete can remove every row: [A query is immutable](#a-query-is-immutable).
3. **On an older database server, queries fail** until you declare its version: [The version of your database](#set-the-version-of-your-database).
4. **Outside UTC, the dates and times move**, and the rows you have must be converted: [Dates and times](#dates-and-times-in-a-process-outside-utc).
5. **SQLite: a date stored as text stops matching**: [The precision of the dates](#sqlite-the-precision-of-the-dates-and-times-as-text).
6. **Oracle commits statements outside a transaction**, and a nested transaction rejects: [Transactions](#transactions).
7. **Your `catch` stops matching**: [Errors](#errors).
8. **Code that tests `!row.assignee` stops finding the missing rows**, if the object has a value about them: [Left joins](#the-object-of-a-left-join-that-finds-no-row).
9. **A custom type without its conversion arrives converted**: [Custom types](#custom-types-are-converted-as-their-family).
10. **Oracle: a uuid, a time or a quoted name isn't found**: [Oracle](#oracle-the-date-of-a-time-of-the-day).
11. **An old property in your connection class is ignored**: [Properties](#properties-of-the-connection-that-no-longer-exist).
12. **A query runner rejects a configuration, or ignores a setting of the driver**: [Query runners](#query-runners).
13. **`MockQueryRunner` throws outside a transaction**: [Tests](#tests-with-mockqueryrunner).

### Set the version of your database

Every connection has one `compatibilityVersion`, and its default is the latest version of each database. **On an older server, queries that worked in v1 now fail**, until you declare the version, as `major * 1_000_000 + minor * 1_000 + patch`. On SQL Server and Oracle, that number isn't the one in the name: SQL Server 2022 is 16.0.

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
| [SQL Server](../../databases/sqlserver/versions.md#the-name-and-the-number-of-a-version) 2025 (17.0) | `16_000_000` | `current_date`, `json_arrayagg`, `json_object`, `substring` without a length |
| SQL Server 2022 (16.0) | `15_000_000` | `greatest`, `least` |
| [Oracle](../../databases/oracle/versions.md#the-name-and-the-number-of-a-version) 23ai (23.4) | `21_003_000` for 21c, `19_000_000` for 19c | `Values` written with the `values` table constructor, `from` in an update, `using` in a delete |

This only chooses the syntax.

### A query is immutable

Each method of a query returns a new query and leaves the one it is called on as it was. Code that calls a method on a query in a variable and doesn't use what it returns still compiles, and the change is lost:

```ts
const companyId: number | undefined = 1

const query = connection.deleteAllowingNoWhereFrom(tCustomer)
if (companyId !== undefined) {
    query.where(tCustomer.companyId.equals(companyId)) // v2: lost, the delete removes every row
}
await query.executeDelete()
```

Write the condition in the chain, with an `IfValue` method (`.where(tCustomer.companyId.equalsIfValue(companyId))`), or build it in a variable and give it to one `where`. The same goes for a `limit`, an `orderBy` or a `set`.

### Transactions

**A function returning an array of queries no longer waits for them.** The transaction commits at once and resolves to an array of promises, even if one of them fails; in v1, a failure rolled back. Await each query inside an async function. Search your code for this form: the promise rules of a linter don't find it.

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

**Oracle: statements outside a transaction are committed.** In v1, nothing committed them. If your code commits by hand after those statements, remove that. If you run a transaction of your own over that connection, use [`forUseInTransaction`](../../databases/oracle/query-runners/oracledb.md#inside-a-transaction-something-else-manages).

**PostgreSQL, Oracle: a nested transaction rejects** with `NESTED_TRANSACTION_NOT_SUPPORTED`. In v1 the inner commit committed everything: don't nest them. On PostgreSQL you can keep them with [`allowNestedTransactions: true`](../../databases/postgresql/query-runners/pg.md#nested-transactions).

### Errors

**Review every `catch` that handled an error of the library.** The classes, the messages and the `cause` are others, so a `catch` written for v1 keeps compiling and stops matching. Search for comparisons with `error.message` and reads of `error.cause` around a transaction, and write them with [`error.errorReason.reason`](../../api/error-management/overview.md):

| | v1 | v2 |
|---|---|---|
| Class | `ChainedError` or `Error` | `TsSqlQueryExecutionError` or `TsSqlProcessingError`, which extend `TsSqlError` |
| What failed | Read the message, or the error of the driver | `error.errorReason.reason`, the same on every database |
| `error.cause` | The error of the driver; in a transaction, a `ChainedError` around it | The error of the driver, once |
| An error your code throws inside `connection.transaction(...)` | A `ChainedError` with yours in `cause` | Yours, as you threw it: `error instanceof OutOfStockError` |
| What a `disallow…` method refused | `error.disallowedPropery`, `error.disallowedIndex` | `error.disallowedProperty`, [`error.disallowedRowIndex`](../../queries/insert.md#the-row-that-failed) |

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

The errors the library raises itself have a reason too ([all of them](../../api/error-management/library-raised-errors.md)):

| v1 message | Reason |
|---|---|
| `No result returned by the database` | `NO_RESULT` |
| `The update operation didn't update the minimum of ...`, and the same for insert and delete | `MINIMUM_ROWS_NOT_REACHED` |
| `The update operation updated more that the maximum of ...`, and the same for insert and delete | `MAXIMUM_ROWS_EXCEEDED` |
| `There is no open transaction` | `NOT_IN_TRANSACTION` |
| `Invalid int value received from the db: ...`, and the same for the other types | `INVALID_VALUE_RECEIVED_FROM_DATABASE` |

**A failure always arrives through the promise.** The `execute*` methods, `transaction`, `commit` and `rollback` reject instead of throwing when they are called. With `await` inside a `try` nothing changes; a promise you ignore becomes an unhandled rejection ([docs](../../api/error-management/overview.md#how-each-error-arrives)).

**An integer too big now fails.** One above `Number.MAX_SAFE_INTEGER` that the driver already rounded rejects with `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE`; v1 returned the rounded value. Declare the column `'bigint'`, and on SQLite enable the big integers of your driver too.

**`valueWhenNull('')` without `allowEmptyString` fails** when the empty text arrives as null, with `MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE`; v1 gave no value where its type promised a text. Set [`allowEmptyString`](../../configuration/connection.md#allowing-empty-string), or keep the value optional, as you must on Oracle.

### The object of a left join that finds no row

In an object whose values come from the same left join, a value about the missing row keeps the object when there is no row; v1 left the object out, and that value never arrived. Such a value is `isNull()`, `isNotNull()` or `valueWhenNull(...)` of a column required in its table, `count`, `countAll`, `countDistinct` or `aggregateAsArray…`. For an issue without assignee:

```typescriptreact
assignee: {
    id: assignee.id,
    name: assignee.fullName.valueWhenNull('Unassigned')
}
// v1: the result has no assignee
// v2: assignee: { name: 'Unassigned' }
```

So `!row.assignee` no longer finds the issues without assignee, and `row.assignee.id` is optional. An element of `aggregateAsArray` with such a value isn't left out either. Test the value, `row.assignee.id === undefined`, or mark a column of the join with `asRequiredInOptionalObject()`, which keeps the object of v1 ([docs](../../queries/complex-projections.md#a-value-about-the-missing-row-keeps-the-object)).

### Custom types are converted as their family

A custom type whose conversion you didn't register came as the driver gave it. Now its family converts it:

| Its class extends | Its values are now |
|---|---|
| `IntegersType` (`customInt`) | Checked and converted as an `int`: a value past `Number.MAX_SAFE_INTEGER` is rejected. On SQL Server it is sent as an `int`, so for values above 2,147,483,647 give the class [an SQL data type of 8 bytes](../../advanced/data-types/own-data-types.md#its-type-in-the-database) |
| `RealsType` (`customDouble`) | A `number`, also if the driver gives a decimal as text: to keep every digit, use [`DecimalsType`](../../configuration/data-types.md#exact-decimals) |
| `UuidsType`, `LocalDatesType`, `LocalTimesType`, `LocalDateTimesType` | Converted as a `uuid`, a `localDate`, a `localTime` or a `localDateTime` |
| `EnumType`, `EqualableType`, `ComparableType` | Not converted, as before |

To keep a value as it comes, [register its conversion](../../advanced/data-types/own-data-types.md#its-conversions-a-type-adapter-in-the-class). An override of the connection that only sent an integer of yours as an `int` is no longer needed.

A uuid that `connection.executeFunction` returns is converted from the form the database stores it in. If your function already returns it as text, declare the result as `'string'`.

### Dates and times in a process outside UTC

v2 keeps every date and time in UTC, whatever the zone of the process (see [Time zones](../../configuration/time-zones.md)). **With the process in UTC nothing changes**, and running it there (`TZ=UTC`) is still the advice. With the process in another zone, on PostgreSQL, MySQL, MariaDB and Oracle:

- **What you read moves.** A `timestamp` holding `2024-01-14 12:30:00`, read in `Europe/Madrid`, was `2024-01-14T11:30:00.000Z`, and is `2024-01-14T12:30:00.000Z`. Read a `localDateTime` and a `localTime` with `getUTCHours()`, `getUTCDate()`… instead of `getHours()`, `getDate()`…, and format them with `timeZone: 'UTC'`.
- **What you send moves.** `new Date(2024, 0, 14, 9, 15)`, built in Madrid, was stored as `09:15` and is now stored as `08:15`. Build the values with `Date.UTC(...)`.
- **The rows already written are in the zone of v1.** Convert them once, before v2 writes new ones. On PostgreSQL, for a `timestamp` written from `Europe/Madrid`:

    ```sql
    update release set signed_off_at = (signed_off_at at time zone 'Europe/Madrid') at time zone 'UTC';
    ```

    `2024-01-14 10:30:00` becomes `2024-01-14 09:30:00`, and `2024-07-14 14:30:00` becomes `2024-07-14 12:30:00`. If you can't convert them, read and write that column through a [type adapter](../../advanced/data-types/type-adapters.md) on a `LocalDateTimesType` of yours.
- **The session of the database must be in UTC** for a `TIMESTAMP` of MySQL and MariaDB, and for a `TIMESTAMP WITH LOCAL TIME ZONE` of Oracle. With `oracledb`, set the environment variable `ORA_SDTZ=UTC`; don't set a `TimeZone` in the configuration of `pg` or postgres.js, nor `useUTC: false` in the one of `mssql`: the query runner rejects them. If your database isn't in UTC, declare its [`databaseTimeZone`](../../advanced/dates-and-times/outside-utc.md).

A column with zone, like `timestamptz` or `datetimeoffset`, keeps its instant, as in v1. On SQLite, see [the zone of the dates and times](#sqlite-the-zone-of-the-dates-and-times).

### Oracle: the date of a time of the day

Oracle has no type of a time alone, and keeps a `localTime` on one date: 1970-01-01 in v1, 1972-01-01 in v2. A time v1 wrote doesn't match a comparison with a value of v2. If your database has such times, keep that date:

<!-- doc-code-snippet-template: oracle -->
```ts
class DBConnection extends OracleConnection<'DBConnection'> {
    protected override dateOfStoredTimes = '1970-01-01'
}
```

### Oracle: the functions of the uuids

v1 kept a uuid with the functions `uuid_to_raw` and `raw_to_uuid` of your database. v2 calls the ones of Oracle 23.9, which take version 4 uuids only. If your Oracle is older, your uuids aren't version 4, or your functions reorder their bytes, choose the strategy `'custom-functions'`, which calls `tsq_uuid_to_raw` and `tsq_raw_to_uuid`:

<!-- doc-code-snippet-template: oracle -->
```ts
class DBConnection extends OracleConnection<'DBConnection'> {
    protected override uuidStrategy = 'custom-functions' as const
}
```

Create them so that they read the uuids you have: [`tsq-uuid-functions-time-first.sql`](../../databases/oracle/functions/tsq-uuid-functions-time-first.sql) is the example of v1 for UUID v1, and [`tsq-uuid-functions.sql`](../../databases/oracle/functions/tsq-uuid-functions.sql) keeps the bytes as they are.

### Oracle: the names created quoted in lower case

v1 quoted some words that Oracle accepts as a name, like `plan` or `body`; v2 doesn't. If your table or column was created quoted, in lower case, declare it with its quotes: `this.column('"plan"', 'string')` ([docs](../../configuration/connection.md#quoting-identifiers)).

### SQLite: the zone of the dates and times

On SQLite the [strategy of dates](../../databases/sqlite/index.md#the-date-functions-and-the-time-zone) (`getDateTimeFormat`) decides the zone, as in v1:

- **With a `localdate` strategy, the default**, a `localDateTime` and a `localTime` are still in the zone of the application. Go on with `getHours()`, `getDate()` and the other local getters, and with `new Date(2024, 0, 14, 9, 15)`.
- **With a `UTC`, Julian day or Unix time strategy**, read them with the UTC getters, as on the other databases.

You don't have to change the strategy. Do it if your code also runs on another database, or if you need exact instants: a `localdate` text [loses the hour that repeats](../../databases/sqlite/index.md#the-limits-of-localdate) when the summer time ends. Then convert the rows once, before v2 writes new ones, in the zone of the application that wrote them: `TZ=Europe/Madrid sqlite3 app.db < convert.sql`.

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

- **A statement run twice moves the values twice**: run it in a transaction, and check some rows before you commit. A time in the hour that repeats may come out one hour off.
- **A `localDate` is a calendar day**: its text is the same in every text strategy. To a number, convert it without `'utc'`: `unixepoch(released_on)`, times 1000 for milliseconds, or `julianday(released_on)`.
- **A `localTime` has no day**, so there is no offset to convert. Leave its text as it is, with a `Z` for a strategy with it. To a number, `unixepoch('1970-01-01 ' || cutoff_time)`, times 1000 for milliseconds, or `julianday('1970-01-01 ' || cutoff_time) - julianday('1970-01-01')`. Or keep the times as they are, with a `getDateTimeFormat` that gives the old strategy for `'time'`.

### SQLite: the precision of the dates and times as text

Each strategy of `getDateTimeFormat` as text now says its precision, and the old names don't compile: `'localdate as text'` becomes `'localdate seconds as text'` or `'localdate milliseconds as text'`, `'UTC as text using T separator'` becomes `'UTC seconds as text using T separator'` or `'UTC milliseconds as text using T separator'`, and so on. The default is now `'localdate milliseconds as text'`.

In v1, a value had three decimals only when its milliseconds weren't 0. Now a strategy writes every value with the same width:

| Strategy | v1 wrote | Now |
|---|---|---|
| `milliseconds` | `10:00:00` and `10:00:00.500` | `10:00:00.000` and `10:00:00.500` |
| `seconds` | `10:00:00` and `10:00:00.500` | `10:00:00` and `10:00:00`: the milliseconds are dropped |

These values are compared as text, and the rows you have keep theirs: with `milliseconds`, `equals` doesn't find a row stored as `10:00:00`, with no error. Normalize each column of a `localDateTime` or a `localTime` with the statement for the strategy you choose. Running it again changes nothing.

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

The same statements work with the `T` separator. Columns with a `localDate` don't change, and neither do the numeric strategies. If the schema or a trigger writes the value, use the expression of your strategy: see [Values generated by the database](../../databases/sqlite/index.md#values-generated-by-the-database).

Choose `seconds` if other code writes in those columns with SQLite's own functions, which have no decimals: `UTC seconds as text` is the text of `current_timestamp`.

### Properties of the connection that no longer exist

A property left in your connection class still compiles and does nothing, unless you wrote `override` on it. Search for these:

| v1 | v2 |
|---|---|
| `MySqlConnection.compatibilityMode = true` | `compatibilityVersion = 5_007_000` |
| `MariaDBConnection.alwaysUseReturningClauseWhenInsert` | Remove it: `returning` is the default. In a database older than 10.5, `compatibilityVersion = 10_004_000` |
| `SqliteConnection.compatibilityMode` | Remove it: the default was `true`, and now it is the modern SQL. In an old SQLite, `compatibilityVersion` from the table above |
| `insesitiveCollation` | `insensitiveCollation`. Left as it is, the case-insensitive operations lose your collation |

### Query runners

- **SQL Server: `predefinedTypes` of `MssqlPoolQueryRunner` is gone.** A subclass that assigned it has no effect now: give the type in [`driverTypeOf`](../../databases/sqlserver/query-runners/mssql.md#the-type-of-the-parameters).
- **`ConsoleLogQueryRunner`: `logResults` was the other way round**: `true` logged no results and `false` logged them. Swap the value you pass.
- **`BetterSqlite3QueryRunner` no longer forces `safeIntegers(true)`.** To read integers above the safe range, enable it in the database ([docs](../../databases/sqlite/query-runners/better-sqlite3.md#large-integers)).
- **Oracle: a `boolean` given to a procedure is bound as a PL/SQL `BOOLEAN`.** For a `NUMBER` parameter it fails with `PLS-00306`: give it an `int`, `this.const(flag ? 1 : 0, 'int')`.
- **Some configurations of the driver are rejected**, with `INVALID_CONFIGURATION`. The *Connection requirements* of each query runner have the detail, like [oracledb](../../databases/oracle/query-runners/oracledb.md#connection-requirements):

    | Driver | Rejected |
    |---|---|
    | `pg` | `binary: true` |
    | postgres.js | A `transform` of the results; outside UTC, `infer: true` |
    | `mssql` | `camelCaseColumns`, `columnNameReplacer`, a `textsize` below the default; outside UTC, `useUTC: false`. Also [`NOCOUNT` on](../../databases/sqlserver/query-runners/mssql.md#connection-requirements), after the statement ran |
    | `oracledb` | Outside UTC, no `ORA_SDTZ` in the zone of the database |

- **The settings of the driver that change a value no longer apply to the queries of the library**, like the parsers of dates of `pg`, `dateStrings` and `typeCast` of `mysql2` and `mariadb`, or `fetchTypeHandler` and `fetchAsString` of `oracledb` (the page of each driver lists them). If you used one to shape what the library returned, use a [type of yours](../../advanced/data-types/own-data-types.md) with its conversion. The ones the docs recommended for large integers are no longer needed.
- **A date or a time that doesn't exist is rejected when it's read**, like `2024-02-30` or `24:00:00`: before, it became another day. To keep it, read it with a type of your own ([docs](../../configuration/dates-as-date.md#a-value-outside-the-calendar)).

### Tests with MockQueryRunner

`MockQueryRunner` now follows the transactions like a real driver: `commit`, `rollback`, `getTransactionMetadata()` and the deferred functions fail with `NOT_IN_TRANSACTION` outside a transaction. Wrap those calls in one ([docs](../../configuration/query-runners/general-purpose/MockQueryRunner.md#transactions)). A nested transaction still works there, so a mock doesn't show that a real query runner rejects it.

`MockQueryRunner` and `NoopQueryRunner` take no database: `new MockQueryRunner(fn, 'postgreSql')` is `new MockQueryRunner(fn)`. The other options are an object. And in your function:

- A branch for `'isTransactionActive'` doesn't compile: remove it, the mock no longer calls it.
- `params` is `readonly unknown[]`: an annotation `params: any[]` doesn't compile, and neither does `params[0].toFixed()`. Remove the annotation, and check the value first (`typeof params[0] === 'number'`).
- To accept an error as one of the database, override the method [`isSqlError`](../../configuration/query-runners/general-purpose/MockQueryRunner.md#errors-of-the-database) in a subclass: it is no longer an option.

`NoopQueryRunner` is now a mock: `isMocked` is `true`, and an error your code throws in a transaction reaches you as it is, and out parameters are only accepted on Oracle.

## If you extended the library

You can skip this section if you only write queries. The compiler finds most of it.

### Type adapters and the transforms of the connection

`transformValueFromDB`, `transformValueToDB` and `transformPlaceholder` receive a context instead of the type of the value. A type adapter receives it before `next`, `transformValueToDB(value, context, next)`; the connection, at the end, `transformValueToDB(value, context)`.

```typescriptreact
// v1
protected override transformValueToDB(value: unknown, type: string): unknown {
    if (type === 'MyIntTypeName') {
        return super.transformValueToDB(value, 'int');
    }
    return super.transformValueToDB(value, type);
}
```

```ts
// v2
import type { TypeAdapterValueToDBContext } from "ts-sql-query"
class DBConnection extends PostgreSqlConnection<'DBConnection'> {
    protected override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (context.originalType.type === 'MyIntTypeName') {
            context.setRequestedType('int')
        }
        return super.transformValueToDB(value, context);
    }
}
```

- **The type is a class, not its name.** Compare its name, `context.requestedType.type === 'MyIntTypeName'`, or the class, `context.requestedType === MyIntType`.
- **To change the type**, call `context.setRequestedType(...)` before `next` or `super`, with a built-in name or a class of yours. The parameter is sent with that type too (see [The original and the requested type](../../advanced/data-types/type-adapters.md#the-original-and-the-requested-type)).
- **`transformPlaceholder(placeholder, context)`** no longer receives `forceTypeCast` nor the value sent: the value is `context.valueSentToDB`, and `forceTypeCast` is set in `transformValueToDB`, `context.forceTypeCast = true`. The placeholder comes with its cast, if it has one. An override that cast every parameter on PostgreSQL is [no longer needed](../../databases/postgresql/index.md#the-type-of-a-parameter).

### Dynamic picks

`expandTypeFromDynamicPickPaths` and `expandTypeProjectedAsNullableFromDynamicPickPaths` take only the result of selecting what `dynamicPickPaths` picked from the same fields, or an array typed as that pick. In v1 they took any rows:

| v1 | v2 |
|---|---|
| The rows of another select, or rows written by hand | The rows of `select(dynamicPickPaths(...))`, with other columns next to it if you need them: `{ ...dynamicPickPaths(...), total: ... }` |
| A single `row`, typed as the pick | `expandTypeFromDynamicPickPaths(fields, picked, [row], ['id'])[0]!` |
| A `page`, typed as the pick | `{ ...page, data: expandTypeFromDynamicPickPaths(fields, picked, page.data, ['id']) }` |
| A list of properties always included that `dynamicPickPaths` didn't receive | The same list in both |

See [Expanding result types from dynamic picks](../../dynamic/helper-types/picks.md#expanding-result-types-from-dynamic-picks).

### Your own query runner, and the connection of the driver

To log or intercept queries, prefer [`InterceptorQueryRunner`](../../configuration/query-runners/general-purpose/InterceptorQueryRunner.md): a class that extends it only implements `onQuery`, `onQueryResult` and `onQueryError`.

If your code calls a query runner:

| v1 | v2 |
|---|---|
| `queryRunner.execute((connection, transaction) => ...)` | `queryRunner.execute((connection) => ...)`: one argument, the [connection to run statements on](../../queries/transaction.md#using-the-drivers-connection-in-the-transaction) |
| `queryRunner.getNativeRunner()` of postgres.js or mssql | Typed also as the transaction (and, with postgres.js, the reserved connection) you can create it with: check which one it is |
| `queryRunner.isMocked()`, `lowLevelTransactionManagementSupported()`, `executeInTransactionCallsBeginAndCommit()`, `nestedTransactionsSupported()` | Properties: `queryRunner.isMocked` |
| `queryRunner.executeSelectManyRows(sql, params)`, `executeInsert(sql, params)`, ... | `queryRunner.executeQuery('selectManyRows', sql, params, context)`, with the names of `QueryType`. `params` is required. The context is `connection.createQueryContext()`, so a query runner you used alone is given to a connection ([SQL written by hand](../../advanced/running-queries/query-execution-metadata.md#sql-written-by-hand)) |
| `queryRunner.addParam(params, value)`, `addOutParam(params, name)` | `addParam(params, value, type, context)`, `addOutParam(params, name, type, context)`: the type of the value, or `undefined` to send it as before |
| Your own placeholders in that SQL | The ones `addParam` returns. Oracle binds by name, `:0`, `:1`; better-sqlite3 numbers them, `?1`, `?2`, and doesn't bind a bare `?` |
| `getQueryExecutionName(query, params)`, `getQueryExecutionMetadata`, `getQueryExecutionStack`, `getFunctionExecutingQuery`, `isSelectPageCountQuery` | `context.executionName`, `executionMetadata`, `executionStack`, `functionExecutingQuery` and `isSelectPageCount`, of the [context](../../advanced/running-queries/query-execution-metadata.md), the last argument of each method of an interceptor, a logger and a mock |
| `params: any[]`, `result: any` and `error: any`, in a logger or an interceptor | `readonly unknown[]` and `unknown`. A declaration with `any` keeps compiling; without annotations, check a value before you use it (`error instanceof Error ? error.message : String(error)`) |
| `new MySql2PoolQueryRunner(pool, 'mariaDB')`, and the same in `MySql2QueryRunner`, `MariaDBQueryRunner` and `MariaDBPoolQueryRunner` | `new MySql2PoolQueryRunner(pool)`: remove the database |
| `executeInTransaction` with a function returning an array | Await each query inside the function |

If you wrote a query runner:

- Each method that executes or adds to a query (`executeQuery`, `executeBeginTransaction`, `executeCommit`, `executeRollback`, `executeInTransaction`, `addParam`, `addOutParam`, `addResultColumn`) receives the context of the query last: pass it on to the query runner you wrap. The ones of a transaction receive its options before it.
- **If it implements `QueryRunner`**: one `executeQuery(queryType, query, params, context)` replaces the method of each type of query, and the four properties of the table above are getters. Add `createRejectedPromise`, `getErrorReason`, `isSqlError` and `addResultColumn(name, type, context)`, which returns the alias of a column; `createResolvedPromise` must adopt a promise it receives.
- **If it extends `ManagedTransactionQueryRunner` or `SqlTransactionQueryRunner`** (from `__UNSUPPORTED__`): implement `executeQueryReturning` and `executeMutation`, and inherit the rest.
- **If it extends `AbstractPoolQueryRunner`** (from `__UNSUPPORTED__`): `getConnection()`, `queryRunnerOf(connection)` and `releaseConnection(connection)` replace `createQueryRunner` and `releaseQueryRunner`. Its type arguments are the connection and its query runner, `AbstractPoolQueryRunner<PoolClient, PgQueryRunner>`.
- **If it extends `MssqlPoolQueryRunner`** and read `predefinedTypes`: override `getType(params, index)`, or use `driverTypeOf`.
