# Security

This page answers two questions: what keeps the data of a request out of the SQL of a query, and what is left to your code. A request is anything that arrives from outside your code: the body of an HTTP request, a query string, a form, a message from another system.

It isn't about who can see what. Which rows and columns each user may read or change is a decision of your application, written in its queries, and nothing on this page takes its place: see [What none of this replaces](#what-none-of-this-replaces).

## In short

| What comes from a request | What happens | Section |
|---|---|---|
| A value: in a condition, a `set`, a filter, `limit` or `offset` | It goes as a parameter, after checking its data type | [Values go as parameters](#values-go-as-parameters) |
| The order, the columns to return, a filter | It's looked up among what your code declared, and never copied to the SQL | [What a request can name](#what-a-request-can-name) |
| The name of a table, a column, an alias, a function, a collation, or the text of a fragment | It's written in the SQL. These come from your code only | [Names come from your code](#names-come-from-your-code) |
| A value of a data type of your own | It reaches the driver as it arrives | [Values of a data type of your own](#values-of-a-data-type-of-your-own) |
| The object given to `set` | Every column it names is written | [Writing what a request sends](#writing-what-a-request-sends) |
| A filter of any size | It's followed as deep and as wide as it is | [Big or deeply nested filters](#big-or-deeply-nested-filters) |

Three more things depend on you: [the errors you return](#errors-returned-to-the-caller), [the logs](#logs), and [the ids that leave the backend](#ids-that-leave-the-backend). With the mysql2 driver, read also [Drivers that write the values in the SQL](#drivers-that-write-the-values-in-the-sql).

## Values go as parameters

Every value a query receives is sent to the database as a parameter, apart from the text of the SQL: the values of a condition, of a `set` or of a filter, the `limit` and the `offset`, a `const`. A text that looks like SQL is only a text:

```ts
const nameFromTheRequest = "x' or '1'='1";

const customers = await connection.selectFrom(tCustomer)
    .where(tCustomer.firstName.equals(nameFromTheRequest))
    .select({
        id: tCustomer.id,
        firstName: tCustomer.firstName
    })
    .executeSelectMany();
```

The executed query is:

=== "MariaDB"
    ```mariadb
    select 
        id as id, 
        first_name as firstName 
    from customer 
    where first_name = ?
    ```
=== "MySQL"
    ```mysql
    select 
        id as id, 
        first_name as firstName 
    from customer 
    where first_name = ?
    ```
=== "Oracle"
    ```oracle
    select 
        id as "id", 
        first_name as "firstName" 
    from customer 
    where first_name = :0
    ```
===+ "PostgreSQL"
    ```postgresql
    select 
        id as id, 
        first_name as "firstName" 
    from customer 
    where first_name = $1
    ```
=== "SQLite"
    ```sqlite
    select 
        id as id, 
        first_name as firstName 
    from customer 
    where first_name = ?1
    ```
=== "SQL Server"
    ```sqlserver
    select 
        id as id, 
        first_name as firstName 
    from customer 
    where first_name = @0
    ```

The parameters are: `[ "x' or '1'='1" ]`

The query looks for a customer whose first name is that text, and finds none.

Before sending a value, the library checks that it's a value of the data type of its column. A text where a number goes, like `"1 or 1=1"` as an id or `"10; drop table customer"` as a limit, or an object where a text goes, rejects the promise of the execute method with the reason `INVALID_VALUE_TO_SEND_TO_DATABASE`, and nothing is sent to the database.

The methods that look for a text inside another one, like `contains`, `startsWith`, `endsWith` and their `IfValue` and `Insensitive` variants, escape the wildcards of `like` in the value: `containsIfValue('50%')` looks for the text `50%`, not for any text with `50` in it. `like`, `notLike` and their `Insensitive` variants receive the pattern as it is, with its wildcards; give them a value of a request only if its wildcards are what you want.

## What a request can name

Some parts of a query can come from a request as a name: the order, the columns to return, the fields of a filter. The library looks the name up among what your code declared, or in a closed list, and writes in the SQL what it found, never the text of the request:

| What the request sends | What to use | What is accepted | Otherwise |
|---|---|---|---|
| An order, like `"firstName desc"` | [`orderByFromString`](../dynamic/optional-parts/order-and-page.md#order-by-from-a-string), `orderByFromStringIfValue` | The properties of the select, and the order modes of the library | `ORDER_BY_COLUMN_NOT_IN_SELECT`, `INVALID_ORDER_BY_ORDERING` |
| The name of a property of the select, as a text | `orderBy(name, mode)`, `groupBy(name)` | The properties of the select, and the order modes of the library | `ORDER_BY_COLUMN_NOT_IN_SELECT`, `INVALID_ORDER_BY_ORDERING`, `GROUP_BY_COLUMN_NOT_IN_SELECT` |
| The columns to return | [`dynamicPick`, `dynamicPickPaths`](../dynamic/caller-decides/picks.md) | The properties of the object your code gives | Ignored |
| A filter | [`dynamicConditionFor(map).withValues(filter)`](../dynamic/caller-decides/filters.md) | The fields of the map, and the operators of their data types. The values go as parameters | `DYNAMIC_CONDITION_UNKNOWN_COLUMN`, `DYNAMIC_CONDITION_UNKNOWN_OPERATION`, `DYNAMIC_CONDITION_INVALID_FILTER` |
| A value that may be absent | [`equalsIfValue`, `containsIfValue`...](../queries/dynamic-queries.md#optional-conditions-the-ifvalue-methods) | Any value of the data type; with no value there is no condition | `INVALID_VALUE_TO_SEND_TO_DATABASE` |
| The page | `limit`, `offset`, [`limitIfValue`, `offsetIfValue`](../dynamic/optional-parts/order-and-page.md#optional-limit-and-offset) | A number, sent as a parameter | `INVALID_VALUE_TO_SEND_TO_DATABASE` |

The errors of the last column are errors of the caller: [Answering an error of the caller](../dynamic/caller-decides/queries-from-requests.md#answering-an-error-of-the-caller) shows how to tell them apart. A name that comes from `Object.prototype`, like `constructor` or `__proto__`, isn't a property you declared, and it's rejected or ignored like any other unknown name.

## Names come from your code

The library writes in the text of the SQL the names your code gives it. They are part of the query you write, not data:

- The names of the tables, views and columns of the [mapping](../configuration/mapping.md).
- The alias of a table or a view, given with `as`, and the name of a [common table expression](../queries/cte-subqueries.md).
- The properties of a select: each one is the name of a column of the result.
- The properties of the objects of an [array aggregate](../queries/aggregate-as-object-array.md): they are the keys of the JSON the database builds.
- The names of the [procedures](../configuration/mapping.md#calling-a-stored-procedure), [functions](../configuration/mapping.md#calling-a-function-of-the-database) and [sequences](../configuration/mapping.md#using-a-sequence) you call.
- The collations: the name given to [`.collate()`](../configuration/collations.md#collate-force-a-collation-per-value), and the [`insensitiveCollation`](../configuration/collations.md#insensitivecollation-force-the-insensitive-direction-connection-wide) and [`replaceCollation`](../configuration/collations.md#replacecollation-sql-server-and-oracle) of the connection. A collation made only of letters, digits, `_` and `$` (`$` not first on SQLite), or also `#` on Oracle and SQL Server, is written as it is, and any other quoted (always quoted on PostgreSQL).
- The text of a [SQL fragment](../queries/sql-fragments.md#values-in-a-fragment): only the values in `${...}` are parameters.

A name is written as a name, quoted when it needs it (see [Quoting identifiers](../configuration/connection.md#quoting-identifiers)), so a request that chooses one chooses what the query reads or how its result is named. Never build these names from a request. When a request has to choose a column, use the tools of [What a request can name](#what-a-request-can-name), which choose among what you declared; for anything else, keep the options in an object of your code and look up the text of the request in it, with `Object.hasOwn`, so that `constructor` or `toString` don't match.

## Values of a data type of your own

The library knows what a value of each of its data types looks like, and rejects any other: an object where a text goes, a text where a number goes. A [data type of your own](data-types/own-data-types.md) whose family doesn't convert its values, like `EqualableType` or `ComparableType`, has no shape the library can check: its value goes to the driver as it arrives.

A request parsed from JSON has no types. A filter like `{ "token": { "equals": { "a": 1 } } }`, for a column whose values are texts of your own, sends the object `{ a: 1 }` as the value, and what happens next depends on the driver: it can become a JSON text, an array, or an error of the database. It's always a parameter, but not the value you expected.

Check the shape of the request before using it, with a library like Zod, or give the class of the data type a `transformValueToDB` that rejects a value that isn't of the type: see [Its conversions](data-types/own-data-types.md#its-conversions-a-type-adapter-in-the-class).

## Writing what a request sends

An insert or an update writes every property of the object given to `set` that is named as a column, and ignores the properties that aren't columns. This is what makes it convenient to write an object as it arrives, and it's also why such an object writes any column the request names, including one the caller shouldn't decide.

These are the columns written with the values `{ firstName: 'John', lastName: 'Smith', companyId: 2, isAdmin: true }`, received to change the name of a customer:

| | Written | Ignored |
|---|---|---|
| `set(values)` | `first_name`, `last_name`, `company_id` | `isAdmin`, because it isn't a column |
| `set(values).keepOnly('firstName', 'lastName', 'birthday')` | `first_name`, `last_name` | `companyId`, because it isn't in the list, and `isAdmin` |

With `set(values)` alone, the request moves the customer to another company. Keep only the columns the caller may decide:

```ts
const received = {
    firstName: 'John',
    lastName: 'Smith',
    companyId: 2,
    isAdmin: true
};

const updatedCount = await connection.update(tCustomer)
    .set(received)
    .keepOnly('firstName', 'lastName', 'birthday')
    .where(tCustomer.id.equals(10))
    .executeUpdate();
```

The executed query is:

=== "MariaDB"
    ```mariadb
    update customer 
    set 
        first_name = ?, 
        last_name = ? 
    where id = ?
    ```
=== "MySQL"
    ```mysql
    update customer 
    set 
        first_name = ?, 
        last_name = ? 
    where id = ?
    ```
=== "Oracle"
    ```oracle
    update customer 
    set 
        first_name = :0, 
        last_name = :1 
    where id = :2
    ```
===+ "PostgreSQL"
    ```postgresql
    update customer 
    set 
        first_name = $1, 
        last_name = $2 
    where id = $3
    ```
=== "SQLite"
    ```sqlite
    update customer 
    set 
        first_name = ?1, 
        last_name = ?2 
    where id = ?3
    ```
=== "SQL Server"
    ```sqlserver
    update customer 
    set 
        first_name = @0, 
        last_name = @1 
    where id = @2
    ```

The parameters are: `[ 'John', 'Smith', 10 ]`

The ways of limiting what is written:

| You want to | Use |
|---|---|
| Write only a list of columns, silently | `keepOnly` |
| Reject the request when it has another column | `disallowAnyOtherSet` |
| Take out or reject one column the caller can't decide | `ignoreIfSet`, `disallowIfSet` |
| Write an object whose properties have other names, or more properties | A [shape](../queries/shapes.md) |
| Tell the caller what's wrong with each field | Validate the request first, with a library like Zod |

The methods are explained in [Manipulating values to insert](../queries/insert.md#manipulating-values-to-insert) and [Manipulating values to update](../queries/update.md#manipulating-values-to-update).

## Big or deeply nested filters

TypeScript checks a [dynamic filter](../dynamic/caller-decides/filters.md) up to 10 nested `and`, `or` and `not`. A filter that arrives from a request has no types, and while it runs the library follows it as deep and as wide as it is. A filter nested deep enough ends with an error of JavaScript, `RangeError: Maximum call stack size exceeded`, instead of a `TsSqlError`, and a filter wide enough can have more parameters than the database accepts.

Limit the size of the body your server accepts, and validate the shape of the filter before calling `withValues`, with a library like Zod.

## Errors returned to the caller

The message of an error tells what was wrong, and it includes the value: a request that sends `"1 or 1=1"` as an id gets an error whose message is `INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: 1 or 1=1`, with the value also in `errorReason.value`, as it arrived.

The value in a message is written the same way in every error of the library:

- A text as it is, and an object or an array as its JSON: `{"a":1}`.
- Cut to its first 100 characters, followed by `…` and the length of the whole value, when it is longer: a text of 2000 characters is written as its first 100 characters and `… (2000 characters)`.
- The stack of an error writes the same way a value attached to it that isn't an `Error`, like what a failed rollback threw.

Cut or not, the message still has the start of the value. An error of the database can include values of the database, in its message or in the error of the driver, which is in `cause`. See [What an error carries](../api/error-management/overview.md#what-an-error-carries).

Don't send the message of an error to the caller. Send the reason, which is fixed text, and write the rest in your logs:

```ts
import { TsSqlError } from "ts-sql-query"

function answerForTheCaller(error: unknown): { status: number, reason: string } {
    if (error instanceof TsSqlError && error.errorReason.reason === 'INVALID_VALUE_TO_SEND_TO_DATABASE') {
        return { status: 400, reason: error.errorReason.reason };
    }
    return { status: 500, reason: 'INTERNAL_ERROR' };
}
```

[Answering an error of the caller](../dynamic/caller-decides/queries-from-requests.md#answering-an-error-of-the-caller) lists the reasons that are errors of the caller.

## Logs

[`LoggingQueryRunner`](../configuration/query-runners/general-purpose/LoggingQueryRunner.md) gives your functions the SQL and the parameters of each query, and [`ConsoleLogQueryRunner`](../configuration/query-runners/general-purpose/ConsoleLogQueryRunner.md) writes both on the standard output. The parameters are the values of the request and of your rows: passwords, tokens, personal data. Write them only where those values can be, or give `LoggingQueryRunner` functions that leave the parameters out.

## Drivers that write the values in the SQL

The library gives the query runner the SQL and its parameters apart, and most drivers send them apart to the database. mysql2 writes each value in the text of the SQL itself, escaped, before sending it to the server, and that escaping isn't valid when the server or the session has the SQL mode `NO_BACKSLASH_ESCAPES`. See [mysql2](../databases/mysql/query-runners/mysql2.md) before using it with such a server.

## Ids that leave the backend

An id in a URL or in a response can tell how many rows there are, and lets a client try other ids. Whatever form the id takes, it doesn't decide who can read the row: check on each request that the user may read the row of the id it sends. [Public ids](id-manipulation.md) is a guide to the ids you expose.

## What none of this replaces

What this page describes keeps a request from changing the query you wrote. It doesn't decide what each user may see or change:

- Write the rows a user may see in the `where` of your code, from the session of the user, not from the request: a dynamic filter is added to it, and can't remove it. See [Who decides what](../dynamic/caller-decides/queries-from-requests.md#who-decides-what).
- Use [`allowWhen`](../dynamic/caller-decides/restricting-values.md#refuse-a-query-that-uses-a-value) for a column that only some users may use, and [`onlyWhenOrNull`](../dynamic/caller-decides/restricting-values.md#hide-a-value-keeping-the-column) for one they may not see.
- List in the map of a dynamic filter, in the object of a pick and in the select only what the caller may use.
