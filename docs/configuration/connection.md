# Connection

A connection object is what you run your queries with. You define one class for your database, and create an instance of it with a query runner, which connects it to your driver. This page has how to do both, and the options that apply to every database. What is particular to one database is on [its own page](../databases/postgresql/index.md).

## Defining the connection object

You define a class that extends the connection class of your database. It receives one generic argument: a name for the database in your system, which the types use to tie your tables and your queries to this connection.

```ts
import { PostgreSqlConnection } from "ts-sql-query/postgresql";

class DBConnection extends PostgreSqlConnection<'DBConnection'> { }
```

| Database | Class to extend | Imported from |
|---|---|---|
| [MariaDB](../databases/mariadb/index.md) | `MariaDBConnection` | `ts-sql-query/mariadb` |
| [MySQL](../databases/mysql/index.md) | `MySqlConnection` | `ts-sql-query/mysql` |
| [Oracle](../databases/oracle/index.md) | `OracleConnection` | `ts-sql-query/oracle` |
| [PostgreSQL](../databases/postgresql/index.md) | `PostgreSqlConnection` | `ts-sql-query/postgresql` |
| [SQLite](../databases/sqlite/index.md) | `SqliteConnection` | `ts-sql-query/sqlite` |
| [SQL Server](../databases/sqlserver/index.md) | `SqlServerConnection` | `ts-sql-query/sqlserver` |

The class is also the place for what your whole application shares:

- The options on this page, and the ones of each database, like its `compatibilityVersion`: see the page of your database.
- The [stored procedures and functions](mapping.md#calling-a-stored-procedure) you call, and the [sequences](mapping.md#using-a-sequence) you read.
- The conversion of your [own types](../advanced/data-types/own-data-types.md#its-conversions-a-type-adapter-in-the-class).
- Your own [SQL fragments](../queries/sql-fragments.md).

## Instantiating the connection with the database connection

The connection receives a [query runner](query-runners/index.md), which connects it to your database driver. [Which one for your database](query-runners/index.md#which-one-for-your-database) lists them all.

```ts
import { Pool } from 'pg';
import { PgPoolQueryRunner } from "ts-sql-query/postgresql/pg";

const pool = new Pool();

async function main() {
    const connection = new DBConnection(new PgPoolQueryRunner(pool));
    // Do your queries here
    connection // ...
    
    /*
     * Maybe you want to perform the queries in a transaction:
     * await connection.transaction(async () => {
     *     // Do your queries here
     * })
     * 
     * You also can manage the transaction at low level:
     * await connection.beginTransaction();
     * await connection.commit();
     * await connection.rollback();
     */
}
```

!!! warning "Do not share connections between requests"

    A `ts-sql-query` connection object — along with the query runner instances passed to its constructor — represents a **dedicated connection** to the database.

    Therefore, **you must not share the same connection object between concurrent HTTP requests**. Instead, create a new connection object for each request, along with its own query runners.

    Even if the query runner internally uses a connection pool, the `ts-sql-query` connection still represents a single active connection, acquired from the pool. It must be treated as such and never reused across requests.

## Instantiating the connection with a mock database connection

A mock takes the place of the database in a unit test: your function receives each query, checks it and decides its result, and nothing reaches a database. [MockQueryRunner](query-runners/general-purpose/MockQueryRunner.md) has the details.

```ts
import { MockQueryRunner } from "ts-sql-query";

test('my db test', () => {
    const connection = new DBConnection(new MockQueryRunner(
        (type, query, params, index) => {
            switch (index) {
            case 0:
                expect(type).toBe('delete');
                expect(query).toBe('delete from customer where id = $1');
                expect(params).toEqual([10]);
                return 1; // Returns the result of the query execution
            default:
                throw new Error('Unexpected query');
            }
        }
    ));

    // Do your queries here, example:
    const deleteCustomer = connection.deleteFrom(tCustomer)
        .where(tCustomer.id.equals(10))
        .executeDelete();

    return deleteCustomer.then((result) => {
        expect(result).toBe(1);
    });
});
```

## Allowing empty string

By default, the empty string is treated as having no value, on every database:

- A `''` you send is sent as `null`. Setting a required column to `''` is then rejected by the database, because the column doesn't admit `null`.
- A `''` that comes from the database is read as having no value.
- For the methods whose name ends in `IfValue`, `''` [has no value](../queries/dynamic-queries.md), so they leave out the condition or the column.

To send and receive empty strings, set the `allowEmptyString` property of the connection to `true`. Oracle is different whatever the property says: it doesn't keep `''` in a text column, it stores `null`.

```ts
import { PostgreSqlConnection } from "ts-sql-query/postgresql";

class DBConnection extends PostgreSqlConnection<'DBConnection'> { 
    protected override allowEmptyString = true
}
```

Decide this at the beginning of the project: changing it later changes the SQL of every query that uses the `IfValue` methods with an empty string.

### An empty string in a list

In the list of `in`, `notIn`, `inN`, `notInN` and their `IfValue` forms, an element without a value isn't an element, so it is left out of the list. With `t` a text and without `allowEmptyString`:

| Condition | SQL | Parameters |
|---|---|---|
| `t.in(['', 'x'])` | `t in ($1)` | `'x'` |
| `t.notIn(['', 'x'])` | `t not in ($1)` | `'x'` |
| `t.in([''])` | as an empty list, `t.in([])`: no row | none |
| `t.notIn([''])` | as an empty list, `t.notIn([])`: every row | none |
| `t.inIfValue([''])`, `t.notInIfValue([''])` | none: there is no condition | none |
| `t.equals('')`, `t.notEquals('')` | `t = $1`, `t <> $1`: no row, as any comparison with a null | `null` |

With `allowEmptyString` the empty string is one more element of the list, except on Oracle, which takes it as a null whatever the property says.

### An empty text written in the query

An empty text you write in the query, `''` or `connection.const('', 'string')`, as an operand of a text operation means what it means in JavaScript, whatever `allowEmptyString` says. The library writes it in the SQL instead of sending it, so it never becomes `null`. With `t` a text:

| Operation | Gives | SQL |
|---|---|---|
| `t.concat('')`, `connection.const('', 'string').concat(t)` | `t` | `t \|\| ''`; MariaDB and MySQL `concat(t, '')`; SQL Server `t + ''`; Oracle `t` |
| `t.concatIgnoringNull('')` | `t` | `t \|\| ''` (`coalesce(t, '') \|\| ''` for an optional `t`); MariaDB and MySQL `concat_ws('', t, '')`; SQL Server `concat(t, '')`; Oracle `t \|\| ''` |
| `contains('')`, `startsWith('')`, `endsWith('')` and their `Insensitive` forms | `true` for every text, `null` for a `null` text | `t like '%'` |
| `notContains('')`, `notStartsWith('')`, `notEndsWith('')` and their `Insensitive` forms | `false` for every text, `null` for a `null` text | `t not like '%'` |
| `t.replaceAll('b', '')`, `t.replaceAllInsensitive('b', '')` | `t` without each `b` | `replace(t, $1, '')` (the replace of each database, with `''` as the replacement) |
| `t.replaceAll('', 'X')`, `t.replaceAllInsensitive('', 'X')` | `'X'` at every position, as `'ab'.replaceAll('', 'X')` gives `'XaXbX'` | see below |

An empty text to look for is written per database:

| Database | SQL |
|---|---|
| MariaDB | `concat(?, regexp_replace(t, '(?s)(.)', concat('\\1', ?)))` |
| MySQL 8.0 or later | `concat(?, regexp_replace(t, '(?s)(.)', concat('$1', ?)))` |
| Oracle | `regexp_replace(t, '()', :0)` |
| PostgreSQL | `regexp_replace(t, '', $1, 'g')` |
| SQLite | `tsq_ci_replace(t, '', ?1)` with the functions of the library (`libraryFunctions = 'installed'`); without them, a recursive query in a subquery |
| SQL Server 2025 or later | `regexp_replace(t, '(?:)', @0)` |

MySQL before 8.0 and SQL Server before 2025 have no way to do it: there the query is rejected, with the reason `UNSUPPORTED_QUERY`, before anything is sent.

A text to look for that the query computes, like a column, is known only when the query runs. With `allowEmptyString`, an empty one puts the replacement at every position too, on the databases of the table above except Oracle, where an empty text is `null`; the query is `case when <the text is empty> then <the form above> else replace(...) end`. With the `compatibilityVersion` of MySQL 5.7 or of SQL Server before 2025, which have no form to write there, the text stays as it is.

The `IfValue` methods don't change: without `allowEmptyString`, `concatIfValue('')`, `containsIfValue('')` and `replaceAllIfValue('b', '')` take `''` as no value and leave the operation out.

## Insensitive strategies

An insensitive operation, like `startsWithInsensitive`, compares text without distinguishing upper and lower case. By default it's written calling the function `lower` on both sides, except the operations that use `like` on PostgreSQL, which are written with `ilike`. Setting **`insensitiveCollation`** on the connection adds a `… collate <name>` clause instead, which can also ignore accents or follow the rules of a language, by naming a collation of your database. Choose one for the language your users write in.

```typescriptreact
import { PostgreSqlConnection } from "ts-sql-query/postgresql";

class DBConnection extends PostgreSqlConnection<'DBConnection'> { 
    override insensitiveCollation = 'insensitive'
}
```

Set it to the **empty string** (`''`) to write the operation with no `lower()` and no collate, when your column or database is already case-insensitive.

!!! tip "The full guide is the Collations page"

    [Collations & case sensitivity](collations.md) has what a collation is and how to set one on a column or database, the [names to use on each database](collations.md#per-database), [`.collate('<name>')`](collations.md#collate-force-a-collation-per-value) for one value, [`replaceAllInsensitive`](collations.md#replaceallinsensitive-the-insensitive-twin), and [`replaceCollation`](collations.md#replacecollation-sql-server-and-oracle) for `replaceAll` on SQL Server and Oracle.

## Quoting identifiers

The names of the tables, views and columns are written as they are, and quoted only when they need it: when the name is a reserved keyword of the database, or it has a space or another character an unquoted identifier can't have. The connection decides it with three protected methods you can override:

- `isReservedKeyword(word)`: whether the word is a reserved keyword (quoted when used as an identifier); override it to add the words of your database version, or of an extension.
- `forceAsIdentifier(identifier)`: the identifier quoted the way the database does it (`"name"`, `` `name` ``, `[name]`).
- `escape(identifier, strict, allowReservedKeyword)`: the identifier as it is written in the query; by default it calls `forceAsIdentifier` only when the identifier needs it. `allowReservedKeyword` is `true` for the name of a function or a procedure called with `executeFunction` or `executeProcedure`: a reserved word is kept as it is there, because quoted it would no longer be the built-in function of that name (SQL Server reads `[upper](@0)` as a function of yours without its schema).

A table or a column whose name you declare already quoted the way the database quotes an identifier is written as it is: `"Plan"` on PostgreSQL, Oracle and SQLite, `` `Plan` `` on MariaDB and MySQL, `[Plan]` on SQL Server. Declare it so when the table or the column was created quoted, with a name the database would otherwise change: with upper case on PostgreSQL, which lower-cases an unquoted name, or with lower case on Oracle, which upper-cases it:

```ts
import { Table } from "ts-sql-query";

class TOrganization extends Table<DBConnection, 'TOrganization'> {
    id = this.autogeneratedPrimaryKey('id', 'int');
    plan = this.column('"Plan"', 'string');
    constructor() {
        super('"Organization"'); // the name of the table
    }
}
```

A select of the plan of an organization is then written `select "Plan" as plan from "Organization" where id = $1`.

To quote every identifier, override `escape`:

```typescriptreact
import { PostgreSqlConnection } from "ts-sql-query/postgresql";

class DBConnection extends PostgreSqlConnection<'DBConnection'> { 
    protected override escape(identifier: string, strict: boolean, allowReservedKeyword?: boolean): string {
        if (allowReservedKeyword) {
            // The name of a function or a procedure, which quoted wouldn't be the built-in one
            return super.escape(identifier, strict, allowReservedKeyword)
        }
        return this.forceAsIdentifier(identifier)
    }
}
```

A select of the id and the first name of a customer is then written `select "id" as "id", "first_name" as "firstName" from "customer" where "id" = $1` instead of `select id as id, first_name as "firstName" from customer where id = $1`.

!!! warning "Oracle"

    Oracle stores an unquoted name in upper case, so a quoted lower-case one doesn't find it (`ORA-00942`, `ORA-00904`). If your schema was created with unquoted names, upper-case the identifier in the override: `this.forceAsIdentifier(identifier.toUpperCase())`.
