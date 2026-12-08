# Metadata of a query and its parameters

A type adapter knows things about the values it converts that the query runner can't tell from the SQL and the parameters: that a value is personal data and must not be logged, that a parameter must be bound with a type of the driver, that a query reads a table your monitoring wants to count. The **metadata** is how the type adapter tells it: it keeps a value under a key of its own, for one parameter, for one column of the result or for the whole query, and the query runner reads it in the [context of the query](query-execution-metadata.md). The metadata is never sent to the database.

It is for a [type adapter](../data-types/type-adapters.md) (see [The context of a conversion](../data-types/conversion-context.md) for the rest of what it knows), or the transformations of the connection, and a query runner of your own, typically an [`InterceptorQueryRunner`](../../configuration/query-runners/general-purpose/InterceptorQueryRunner.md), or the function of a [`MockQueryRunner`](../../configuration/query-runners/general-purpose/MockQueryRunner.md). Don't confuse it with the data you give a query with `customizeQuery({ queryExecutionMetadata })`, which your code writes, not a type adapter (see [Retrieve additional execution metadata](query-execution-metadata.md#retrieve-additional-execution-metadata)).

## Where it is written and read

| Metadata of | Written with | In | Read with |
|---|---|---|---|
| A parameter | `context.setMetadata(key, value)` | `transformValueToDB`, `transformPlaceholder` | `context.getParam(index)?.getMetadata(key)`, in the context the query runner receives |
| A column of the result | `context.setMetadata(key, value)` | `transformProjection` | `context.getResultColumn(name)?.getMetadata(key)`, in the context the query runner receives; `context.getMetadata(key)` in `transformValueFromDB`, for each value of the column read |
| The query | `context.setQueryMetadata(key, value)` | `transformValueToDB`, `transformPlaceholder`, `transformProjection` | `context.getMetadata(key)`, in the context the query runner receives |

- The key is a `symbol` the type adapter creates, like `Symbol('personalData')`, so it can't collide with the metadata of another adapter or of the library.
- The context of each transformation reads back what was kept: `context.getMetadata(key)` of the parameter or the column, `context.getQueryMetadata(key)` of the query, so an adapter can add to what an earlier call kept.
- It is written while the query is built: each execution of the query reads the same.
- The library calls `transformValueToDB` to look at a value that isn't sent, and `transformProjection` with an empty `sql` to learn what it says; what those calls keep of a parameter or of the query is discarded. A value written as the literal `null` isn't a parameter, so its metadata of a parameter is discarded too.
- The metadata of a column is kept from the call of `transformProjection` that resolves the column when the query is built, which has an empty `sql`: the adapter writes the same whatever the `sql`, as it does for the type it requests. A value inside an [aggregated array](../../queries/aggregate-as-object-array.md) isn't a column of the result: its metadata of a column is discarded, and its `transformValueFromDB` reads none.
- The query runners of the library read their own: the mark of `OracleDateAsTimestampTypeAdapter`, which binds its parameters as a `DATE` on Oracle.

## An example: personal data out of the logs

A column whose values are personal data: its type adapter marks each of its parameters, and the query, and a logger hides the marked values.

```ts
import { InterceptorQueryRunner } from "ts-sql-query";
import type { QueryContext, QueryType, TypeAdapter } from "ts-sql-query";

// The key of this adapter: a symbol of its own
const personalData = Symbol('personalData')

// Marks each parameter of the column, and the query
const personalDataAdapter: TypeAdapter = {
    transformValueToDB(value, context, next) {
        context.setMetadata(personalData, true)
        context.setQueryMetadata(personalData, true)
        return next.transformValueToDB(value, context)
    },
}

// Logs each query, without the values marked as personal data
class HidingLoggingQueryRunner extends InterceptorQueryRunner<void> {
    onQuery(queryType: QueryType, query: string, params: readonly unknown[], context: QueryContext): void {
        const shown = params.map((value, index) => context.getParam(index)?.getMetadata(personalData) ? '***' : value)
        const note = context.getMetadata(personalData) ? '(with personal data)' : ''
        console.log(queryType, query, shown, note)
    }
    onQueryResult(): void {
        // Your HidingLoggingQueryRunner's onQueryResult implementation ...
    }
    onQueryError(): void {
        // Your HidingLoggingQueryRunner's onQueryError implementation ...
    }
}

const tCustomerPersonal = new class TCustomerPersonal extends Table<DBConnection, 'TCustomerPersonal'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string', personalDataAdapter)
    constructor() {
        super('customer')
    }
}()

const customers = connection.selectFrom(tCustomerPersonal)
    .where(tCustomerPersonal.firstName.equals('John'))
    .select({
        id: tCustomerPersonal.id
    })
    .executeSelectMany()
```

```postgresql
select id as id 
from customer 
where first_name = $1
```

The parameters are: `[ 'John' ]`

The result type is:
```tsx
const customers: Promise<{
    id: number;
}[]>
```

With the connection created on a `HidingLoggingQueryRunner` that wraps the query runner of your driver, the query is logged as `selectManyRows select id as id from customer where first_name = $1 [ '***' ] (with personal data)`.

## Hiding the columns of the result

The same adapter can mark the column too, in its `transformProjection`, so the logger hides the values of that column in the rows it logs, in `onQueryResult`. A query of one column (`selectOneColumn`, a `returningOneColumn`) gives the values of that column instead of rows, and the call of a function of the database (`executeFunction`) gives its value: their only column is `context.resultColumns[0]`.

```ts
import { InterceptorQueryRunner } from "ts-sql-query";
import type { QueryContext, QueryType, TypeAdapter } from "ts-sql-query";

const personalData = Symbol('personalData')

// Marks each parameter of the column, and the column in the result
const personalDataAdapter: TypeAdapter = {
    transformValueToDB(value, context, next) {
        context.setMetadata(personalData, true)
        return next.transformValueToDB(value, context)
    },
    transformProjection(sql, context, next) {
        context.setMetadata(personalData, true)
        return next.transformProjection(sql, context)
    },
}

// The row, with the values of the columns marked as personal data hidden; in a query of one column, its value
function hidden<ROW>(row: ROW, queryType: QueryType, context: QueryContext): ROW | '***' | { [key: string]: string | number } {
    if (queryType.includes('OneColumn') || queryType === 'executeFunction') {
        return context.resultColumns?.[0]?.getMetadata(personalData) ? '***' : row
    }
    if (typeof row !== 'object' || row === null) {
        return row
    }
    const shown: { [key: string]: string | number } = {}
    for (const [key, value] of Object.entries(row)) {
        shown[key] = context.getResultColumn(key)?.getMetadata(personalData) ? '***' : value
    }
    return shown
}

// Logs the rows of each query, without the values of the columns marked as personal data
class HidingLoggingQueryRunner extends InterceptorQueryRunner<void> {
    onQuery(): void {
        // Your HidingLoggingQueryRunner's onQuery implementation ...
    }
    onQueryResult(queryType: QueryType, _query: string, _params: readonly unknown[], result: unknown, _payload: void, context: QueryContext): void {
        const rows = Array.isArray(result) ? result.map((row) => hidden(row, queryType, context)) : hidden(result, queryType, context)
        console.log(queryType, rows)
    }
    onQueryError(): void {
        // Your HidingLoggingQueryRunner's onQueryError implementation ...
    }
}

const tCustomerPersonal = new class TCustomerPersonal extends Table<DBConnection, 'TCustomerPersonal'> {
    id = this.primaryKey('id', 'int')
    firstName = this.column('first_name', 'string', personalDataAdapter)
    constructor() {
        super('customer')
    }
}()

const customers = connection.selectFrom(tCustomerPersonal)
    .where(tCustomerPersonal.id.equals(1))
    .select({
        id: tCustomerPersonal.id,
        firstName: tCustomerPersonal.firstName
    })
    .executeSelectMany()

// A query of one column gives the values of that column
const firstNames = connection.selectFrom(tCustomerPersonal)
    .where(tCustomerPersonal.id.equals(1))
    .selectOneColumn(tCustomerPersonal.firstName)
    .executeSelectMany()
```

```postgresql
select id as id, first_name as "firstName" 
from customer 
where id = $1
```

```postgresql
select first_name as result 
from customer 
where id = $1
```

The parameters of each query are: `[ 1 ]`

The result types are:
```tsx
const customers: Promise<{
    id: number;
    firstName: string;
}[]>

const firstNames: Promise<string[]>
```

With the connection created on a `HidingLoggingQueryRunner` that wraps the query runner of your driver, the rows of the first query are logged as `selectManyRows [ { id: 1, firstName: '***' } ]`, and the values of the second one as `selectOneColumnManyRows [ '***' ]`. The queries receive the values as they are: `[ { id: 1, firstName: 'John' } ]` and `[ 'John' ]`.

!!! warning "An aggregated array isn't hidden"

    A value inside an [aggregated array](../../queries/aggregate-as-object-array.md) isn't a column of the result, so it has no mark: the database gives the whole array as one column, which the adapter didn't mark, and the logger above writes it as it comes, with the personal data in it. Hide such a column in the logger by its name, or leave the personal data out of the aggregated array.
