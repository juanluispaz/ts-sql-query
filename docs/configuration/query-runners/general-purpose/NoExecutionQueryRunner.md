# NoExecutionQueryRunner

A query runner that executes nothing: every query, and every statement of a transaction, is rejected with a `TsSqlProcessingError` of reason `QUERY_NOT_ALLOWED`, without reaching a database. It's for a connection made only to use its methods, like converting the types of its database to [SQL data types](../../../advanced/data-types/sql-data-types.md#the-types-of-a-database) in a program that reads the catalogue. It writes the SQL of its database, as [`NoopQueryRunner`](NoopQueryRunner.md) does, which instead pretends to execute and returns empty results. Like it, it is a [`MockQueryRunner`](MockQueryRunner.md), whose answer to each statement is the rejection, so `isMocked` is `true`.

!!! success "Supported databases"

    - [MariaDB](../../../databases/mariadb/index.md)
    - [MySQL](../../../databases/mysql/index.md)
    - [Oracle](../../../databases/oracle/index.md)
    - [PostgreSQL](../../../databases/postgresql/index.md)
    - [SQLite](../../../databases/sqlite/index.md)
    - [SQL Server](../../../databases/sqlserver/index.md)

## Creating it

It needs nothing: the connection tells it its database, and it writes the SQL of that database.

```ts
import { NoExecutionQueryRunner } from "ts-sql-query";

const connection = new DBConnection(new NoExecutionQueryRunner());
const sqlDataType = connection.sqlDataTypeFrom('numeric(18,4)');
// { family: 'exact numeric', precision: 18, scale: 4, native: { postgreSql: 'numeric(18,4)' } }
```

An `execute…` method of a query, or a transaction, on that connection is rejected; so is `connection.queryRunner.execute(fn)`, without calling `fn`, as there is no connection of the driver to give it:

```ts
import { NoExecutionQueryRunner } from "ts-sql-query";

async function main() {
    const connection = new DBConnection(new NoExecutionQueryRunner());
    // Rejected with QUERY_NOT_ALLOWED
    await connection.selectFrom(tCompany).select({ id: tCompany.id }).executeSelectMany();
}
```
