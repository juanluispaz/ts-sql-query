---
search:
  boost: 0.577
---
<!-- doc-code-template: mysql -->
# mysql2

This page explains how to use `ts-sql-query` with the [mysql2](https://www.npmjs.com/package/mysql2) driver. It covers two approaches: using a connection pool or using a single connection directly.

!!! success "Supported databases"

    - [MariaDB](../../mariadb/index.md)
    - [MySQL](../index.md)

!!! info "Tested with"

    [mysql2](https://www.npmjs.com/package/mysql2) `^3.24.6` on **Node.js** and **Bun**.

    This information reflects the driver version pinned in this project's `devDependencies` and the runtimes the test suite runs it on against a real database. Other compatible versions may work but are not actively tested.

!!! warning "Do not share connections between requests"

    Create the pool once, and a connection object with its query runner for each request: they hold the state of the transaction of that request. See [Instantiating the connection](../../../configuration/connection.md#instantiating-the-connection-with-the-database-connection).

## Using a connection pool

For each statement the query runner takes a connection from the pool and gives it back. In a transaction it keeps one connection until the transaction ends.

The query runner uses the callback API of the driver: create the pool with `mysql2`, not with `mysql2/promise`.

```ts
import { createPool } from "mysql2";
import { MySql2PoolQueryRunner } from "ts-sql-query/mysql/mysql2";

const pool = createPool({
  host: 'localhost',
  user: 'user',
  password: 'secret',
  database: 'test',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

async function main() {
    const connection = new DBConnection(new MySql2PoolQueryRunner(pool));
    // Do your queries here
    connection // ...
}
```

## Using a single connection

Every statement runs on the connection you give the query runner: one taken from a pool, as here, or one you created. You release or close it, the query runner doesn't.

```ts
import { createPool } from "mysql2";
import { MySql2QueryRunner } from "ts-sql-query/mysql/mysql2";

const pool = createPool({
  host: 'localhost',
  user: 'user',
  password: 'secret',
  database: 'test',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

function main() {
    pool.getConnection((error, mysql2Connection) => {
        if (error) {
            throw error;
        }
        try {
            const connection = new DBConnection(new MySql2QueryRunner(mysql2Connection));
            doYourLogic(connection).finally(() => {
                mysql2Connection.release();
            });
        } catch(e) {
            mysql2Connection.release();
            throw e;
        }
    });
}

async function doYourLogic(connection: DBConnection) {
    // Do your queries here
    connection // ...
}
```

## Connection requirements

Nothing is rejected: the query runner gives each of its queries the options it needs, which replace those of the connection or the pool for that query. Your own queries through `mysql2` keep yours.

**Not applied to the queries of the library**: `dateStrings`, `supportBigNumbers`, `bigNumberStrings`, `decimalNumbers`, `rowsAsArray`, `typeCast` (a function, or `false`) and `timezone`. A date or a time is read with its digits as UTC, whatever the zone of the process or of `timezone`; a `BIGINT` and a `DECIMAL` arrive with all their digits; the rows are objects with a property per column; and a `typeCast` of yours isn't called.

So large integers need nothing: a `bigint` column is exact, and an `int` column with a value past `Number.MAX_SAFE_INTEGER` (`9_007_199_254_740_991`) is rejected with `PRECISION_LOST_RECEIVING_VALUE_FROM_DATABASE` rather than rounded; read it as `bigint`.

**Required and not checked**: the server's `time_zone` in UTC, which is the zone of the database, and the session left in it: a `TIMESTAMP` column and `now()` follow the session. mysql2 sets no session zone. The query runner can't read either without a query of its own. See [The zone of the database and the session](../../../advanced/dates-and-times/column-kinds-and-session.md#the-zone-of-the-database-and-the-session).

!!! warning "The values are written in the text of the query, escaped with a backslash"

    mysql2 doesn't send the values apart from the query: before sending it, it writes each value inside the text of the query, as a literal, and escapes a quote in a text with a backslash (`it's` is written `'it\'s'`). That escape protects the value only while the server reads the backslash as an escape. It doesn't protect it, and a text that comes from a request can become SQL, when:

    - the `sql_mode` has `NO_BACKSLASH_ESCAPES`, set on the server or in the session: the backslash is then an ordinary character, and the quote after it ends the text;
    - the connection uses a multibyte character set, like `gbk`, `big5`, `sjis` or `cp932`, where the backslash can become part of the character before it.

    mysql2 doesn't take either into account. In those cases use the [mariadb](../../mariadb/query-runners/mariadb.md) driver, which follows the mode of the session and the character set, or [Bun SQL for MySQL](bun_sql_mysql.md). This applies to MySQL and MariaDB alike.

A date outside the calendar, that the SQL mode `ALLOW_INVALID_DATES` keeps, or a zero date, kept without `NO_ZERO_DATE`, is rejected when it's read: see [A value outside the calendar](../../../configuration/dates-as-date.md#a-value-outside-the-calendar).

## Inside a transaction something else manages

When the connection is already in a transaction that something else began and ends, like your own code or [another library](../../../configuration/query-runners/combining-with-another-library.md), create the query runner with `forUseInTransaction`. Its statements run in that transaction, and a transaction can't begin on it: `connection.transaction(...)` and `connection.beginTransaction()` reject with `NESTED_TRANSACTION_NOT_SUPPORTED`. Without the option, the `START TRANSACTION` of that inner transaction would commit the outer one.

For `ts-sql-query` there is no transaction open, so `executeAfterNextCommit`, the other end-of-transaction functions and `getTransactionMetadata()` throw `NOT_IN_TRANSACTION`.

```ts
import type { Connection } from 'mysql2';
import { MySql2QueryRunner } from "ts-sql-query/mysql/mysql2";

async function main(mysql2Connection: Connection) {
    const connection = new DBConnection(new MySql2QueryRunner(mysql2Connection, { forUseInTransaction: true }));
    // Do your queries here, in the transaction
    connection // ...
}
```

## Options of the query runner

The second argument of `MySql2QueryRunner`, optional, is an object of type `MySql2QueryRunnerConfig`, exported from `ts-sql-query/mysql/mysql2`:

- **`database`**: the database to write the SQL for, `'mariaDB'` or `'mySql'`. A connection sets it to its own database when you create it, so you only need it to use the query runner without a connection.
- **`forUseInTransaction`**: the connection is already in a transaction that something else began and ends; see [Inside a transaction something else manages](#inside-a-transaction-something-else-manages).

The second argument of `MySql2PoolQueryRunner`, optional, is an object of type `MySql2PoolQueryRunnerConfig`, exported from `ts-sql-query/mysql/mysql2`, with only `database`, `'mySql'` by default.
