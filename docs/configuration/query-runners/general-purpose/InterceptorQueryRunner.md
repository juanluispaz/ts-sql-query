# InterceptorQueryRunner

A query runner that calls your code before and after each statement, and runs the statement with the query runner it receives in the constructor. What your code returns before the statement reaches it after the statement, like the time it started. If you only need to log, [`LoggingQueryRunner`](LoggingQueryRunner.md), made from this class, gives you the times: it takes an object with your functions, or you extend it and override its methods.

!!! success "Supported databases"

    - [MariaDB](../../../databases/mariadb/index.md)
    - [MySQL](../../../databases/mysql/index.md)
    - [Oracle](../../../databases/oracle/index.md)
    - [PostgreSQL](../../../databases/postgresql/index.md)
    - [SQLite](../../../databases/sqlite/index.md)
    - [SQL Server](../../../databases/sqlserver/index.md)

!!! tip

    `InterceptorQueryRunner` supports synchronous query execution. See the [Synchronous query runners](../../../advanced/running-queries/synchronous-query-runners.md) for more information.

## Creating one

```ts
import type { QueryContext, QueryType } from "ts-sql-query";
import { InterceptorQueryRunner } from "ts-sql-query";

interface DurationPayload {
    startTime: number
}
class DurationLoggingQueryRunner extends InterceptorQueryRunner<DurationPayload> {
    onQuery(queryType: QueryType, query: string, params: readonly unknown[], context: QueryContext): DurationPayload {
        console.log('onQuery', queryType, query, params, context.executionName)
        return { startTime: Date.now() }
    }
    onQueryResult(queryType: QueryType, query: string, params: readonly unknown[], result: unknown, payload: DurationPayload): void {
        const duration = Date.now() - payload.startTime
        console.log('onQueryResult', queryType, query, params, result, duration)
    }
    onQueryError(queryType: QueryType, query: string, params: readonly unknown[], error: unknown, payload: DurationPayload): void {
        const duration = Date.now() - payload.startTime
        console.log('onQueryError', queryType, query, params, error, duration)
    }
}

async function main() {
    const connection = new DBConnection(new DurationLoggingQueryRunner(otherQueryRunner));
    // Do your queries here
    connection // ...
}
```

## The functions you implement

!!! warning "These functions shouldn't throw"

    The statement has already run when `onQueryResult` is called. If it throws, the promise of the query rejects with the reason `UNKNOWN`, although the statement went through and an insert has written its row. Handle your errors inside them.

The `InterceptorQueryRunner` is an abstract class where you must implement the following functions:

- **`onQuery`**: Executed before the query. This function returns the payload data that will be received by the next functions.
- **`onQueryResult`**: Executed after the successful execution of the query. Receives as last argument the payload data created by the `onQuery` method.
- **`onQueryError`**: Executed after the query in case of error. Receives as last argument the payload data created by the `onQuery` method.

This class uses a generic type to define the payload returned by `onQuery` and later received by `onQueryResult` and `onQueryError`.

They receive these arguments:

- **`queryType: QueryType`**: type of the query to be executed. The `QueryType` is defined as:

<!-- doc-code-snippet-template: simplifiedDefinition -->
```ts
type QueryType = 'selectOneRow' | 'selectManyRows' | 'selectOneColumnOneRow' | 'selectOneColumnManyRows' |
    'insert' | 'insertReturningLastInsertedId' | 'insertReturningMultipleLastInsertedId' |
    'insertReturningOneRow' | 'insertReturningManyRows' | 'insertReturningOneColumnOneRow' | 'insertReturningOneColumnManyRows' |
    'update' | 'updateReturningOneRow' | 'updateReturningManyRows' | 'updateReturningOneColumnOneRow' | 'updateReturningOneColumnManyRows' |
    'delete' | 'deleteReturningOneRow' | 'deleteReturningManyRows' | 'deleteReturningOneColumnOneRow' | 'deleteReturningOneColumnManyRows' |
    'executeProcedure' | 'executeFunction' | 'beginTransaction' | 'commit' | 'rollback' | 
    'executeDatabaseSchemaModification' | 'executeConnectionConfiguration'
```

- **`query: string`**: the SQL query to be executed. It will be empty for `beginTransaction`, `commit`, or `rollback`.
- **`params: readonly unknown[]`**: parameters received by the query, the values as the connection hands them to the query runner. The same array goes to every execution of the query, so it's only read: to change a value, copy it. For `beginTransaction`, `commit` and `rollback` they're the options of the transaction: for `beginTransaction`, a `BeginTransactionOpts`, `[isolationLevel, accessMode]`, as the query runner receives them (the level is `undefined` when only the access mode is given, and the array is empty without either); for `commit` and `rollback`, a `CommitOpts` or `RollbackOpts`, always empty. These types are exported from `ts-sql-query`.
- **`result: unknown`**: (only in `onQueryResult`) result of the execution of the query, in the shape of its type of query: see [What `result` holds](#what-result-holds).
- **`error: unknown`**: (only in `onQueryError`) error that happened executing the query, as the driver or the library threw it.
- **`payload`**: (only in `onQueryResult` or `onQueryError`) payload data created by the `onQuery` function.
- **`context: QueryContext`**: the last argument, what the library knows of the query: the name and the metadata you gave it, where in your code it was executed, the type of each parameter and of each column of the result. See [The context of a query](../../../advanced/running-queries/query-execution-metadata.md). The begin, the commit and the rollback of `connection.transaction(...)` receive the same context.

You declare only the arguments you use: a method can stop at `params`, or leave out `context`. A class written for version 1, with `params: any[]`, `result: any` and `error: any`, keeps compiling.

!!! info "If you override `executeQuery`"

    A class of yours that overrides `executeQuery` (or `executeBeginTransaction`, `executeCommit`, `executeRollback`) to change the SQL or the parameters must give the context it received to the query runner it calls: `this.queryRunner.executeQuery(queryType, query, params, context)`. The compiler rejects the call without it. The parameters can be a copy, with values of your own: what the library knows of the query travels in the context, not in the array.

## What `result` holds

`result` is what the query runner gives for the statement, before the library reads it with the types of your query: the rows as the driver delivers them, keyed by the name of each column, and the values as the database returns them (a date can be a `Date` or its text, a decimal its text). It's typed `unknown`: check its shape before you read a property of it.

| `queryType` | `result` |
|---|---|
| `selectOneRow`, `insertReturningOneRow`, `updateReturningOneRow`, `deleteReturningOneRow` | The row, an object; `undefined` without a row (`null` when the function of a `MockQueryRunner` gives it, which the library reads as no row too) |
| `selectManyRows`, `insertReturningManyRows`, `updateReturningManyRows`, `deleteReturningManyRows` | An array of rows |
| `selectOneColumnOneRow`, `insertReturningOneColumnOneRow`, `updateReturningOneColumnOneRow`, `deleteReturningOneColumnOneRow`, `insertReturningLastInsertedId`, `executeFunction` | The value of the only column; `undefined` without a row |
| `selectOneColumnManyRows`, `insertReturningOneColumnManyRows`, `updateReturningOneColumnManyRows`, `deleteReturningOneColumnManyRows`, `insertReturningMultipleLastInsertedId` | An array with the value of the only column of each row |
| `insert`, `update`, `delete` | The number of rows the statement changed |
| `executeProcedure`, `executeDatabaseSchemaModification`, `executeConnectionConfiguration`, `beginTransaction`, `commit`, `rollback` | `undefined` |

!!! info

    When the driver begins and commits the transaction by itself, as `postgres` and Bun SQL do in `connection.transaction(...)`, fake `beginTransaction`, `commit`, and `rollback` will be emitted to allow you to identify them.
