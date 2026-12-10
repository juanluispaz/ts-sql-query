# Select API

This API defines how to construct SQL `SELECT` statements using a fluent interface in `ts-sql-query`. It supports filtering, ordering, pagination, grouping, and joining tables. It also provides support for compound and recursive queries, as well as integration with advanced features like [Oracle](../databases/oracle/index.md)'s `CONNECT BY` or database-specific query customizations.

To learn how to write a select, see [Select](../queries/select.md), and for its parts, [Compound select](../queries/compound-select.md), [Aggregate functions, group by and having](../queries/aggregate-and-group-by.md), [Select page](../queries/select-page.md), [Recursive select](../queries/recursive-select.md), [Complex projections](../queries/complex-projections.md) and [Dynamic queries](../queries/dynamic-queries.md).

The tables go first: `from` and the joins, each `on` right after its join. The other clauses go in any order, with a few rules: `having` after a `group by`, what uses the columns of the select after the `select`, and after a compound operator only what applies to the whole compound select. Each method returns a new query and leaves the one it is called on as it was. See [The order of the clauses](../queries/select.md#the-order-of-the-clauses).

```typescript
interface SelectExpression {
    /** Adds a from to the select query */
    from(table: Table | View): this

    /** Adds a join to the select query */
    join(table: Table | View): this
    /** Adds an inner join to the select query */
    innerJoin(table: Table | View): this
    /** 
     * Adds a left join to the select query. 
     * Note: to use a table or view here you must first call forUseInLeftJoin on it
     */
    leftJoin(source: OuterJoinSource): this
    /** 
     * Adds a left outer join to the select query. 
     * Note: to use a table or view here you must first call forUseInLeftJoin on it
     */
    leftOuterJoin(source: OuterJoinSource): this

    // Optional variants of the joins: the join is left out of the query when no column of it is used
    optionalJoin(table: Table | View): this
    optionalInnerJoin(table: Table | View): this
    optionalLeftJoin(source: OuterJoinSource): this
    optionalLeftOuterJoin(source: OuterJoinSource): this

    /** Adds a condition to the on of the last join, right after it; called several times, the conditions are joined with and */
    on(condition: BooleanValueSource): this

    /** Adds a condition to the where; called several times, the conditions are joined with and */
    where(condition: BooleanValueSource): this
    
    /**
     * Specifies the group by of the select query. A constant (a const, an operation of
     * constants, the current date, a fragment whose ${} are all constants or that has none)
     * isn't accepted: it is the same in every row
     */
    groupBy(...columns: AnyValueSource[]): this
    /** 
     * Specifies the group by of the select query.
     * 
     * If you already defined the select clause, you can use the name of
     * the properties returned by the select instead of its definition: the
     * group by refers to that column of the select; names and values can be
     * mixed. The name of a column that is a constant isn't accepted.
     * 
     * Note: this overload is only available if you define the select clause first.
     */
    groupBy(...columns: Array<string | AnyValueSource>): this
    /**
     * Groups by every column of the select that is not an aggregate and refers
     * to a table or view (constants are left out), each one referred to as a
     * column of the select, like groupBy('<column name>').
     * 
     * Note: only available if you define the select clause first.
     */
    groupByNonAggregatedColumns(): this
    /** Adds a condition to the having, after the group by; called several times, the conditions are joined with and */
    having(condition: BooleanValueSource): this
    /**
     * Creates the having clause using the columns of the select: the
     * function receives them (with the same shape as the select) and each one is
     * written as the same expression the select list computes, with the same
     * parameters (by its alias on MySQL and MariaDB).
     * 
     * Note: this overload is only available if you define the select clause first.
     */
    having(condition: (columns: SelectValues) => BooleanValueSource): this

    /** 
     * Specifies the select clause.
     * It must be an object where the name of the property is the name of the resulting property
     * and the value is the ValueSource where the value will be obtained.
     */
    select(columns: SelectValues): this
    /** Returns the optional values as null instead of optional undefined values. Available once the select clause is given */
    projectingOptionalValuesAsNullable(): this
    /** 
     * Specifies the select clause of a query that returns only one column.
     * It receives as argument the ValueSource where the value will be obtained.
     */
    selectOneColumn(column: AnyValueSource): this
    /** 
     * Specifies the select clause of a query that returns only one column with count(*).
     */
    selectCountAll(): this

    /** 
     * Specifies an order by. It receives the name of a column returned by the query
     * (if you select one column, its name is 'result'), a value source or a raw fragment.
     * A constant isn't accepted as a value source: it is the same in every row.
     */
    orderBy(column: string, mode?: OrderByMode): this
    orderBy(column: AnyValueSource, mode?: OrderByMode): this
    orderBy(column: RawFragment, mode?: OrderByMode): this
    /** Specifies an order by dynamically, parsed from the provided string */
    orderByFromString(orderBy: string): this
    orderByFromStringIfValue(orderBy: string | null | undefined): this
    /** Specifies an order by dynamically, parsed from the provided array of clauses (each element is one order by clause) */

    /**
     * Specifies the maximum number of rows returned by the query; once. A number, or an integer of the query (int,
     * bigint or an integer of the user) of no table, never null; MySQL and MariaDB take only a number or a `const`
     */
    limit(limit: number | NumberValueSource | BigintValueSource): this
    limitIfValue(limit: number | null | undefined): this
    /** Specifies the number of first rows ignored by the query; once, also without limit. Takes what limit takes */
    offset(offset: number | NumberValueSource | BigintValueSource): this
    offsetIfValue(offset: number | null | undefined): this

    // Oracle's connect by syntax, only available on Oracle
    startWith(condition: BooleanValueSource): this
    connectBy(condition: (prior: (column: AnyValueSource) => AnyValueSource) => BooleanValueSource): this
    connectByNoCycle(condition: (prior: (column: AnyValueSource) => AnyValueSource) => BooleanValueSource): this
    orderingSiblingsOnly(): this

    // Query compound operators. intersectAll, exceptAll and minusAll are not available on SQLite and SQL Server
    union(select: CompoundableSubquery): this
    unionAll(select: CompoundableSubquery): this
    intersect(select: CompoundableSubquery): this
    intersectAll(select: CompoundableSubquery): this
    except(select: CompoundableSubquery): this
    exceptAll(select: CompoundableSubquery): this
    minus(select: CompoundableSubquery): this // alias to except
    minusAll(select: CompoundableSubquery): this // alias to exceptAll

    // Recursive queries
    recursiveUnion(fn: (view: View) => CompoundableSubquery): this
    recursiveUnionAll(fn: (view: View) => CompoundableSubquery): this
    recursiveUnionOn(fn: (view: View) => BooleanValueSource): this
    recursiveUnionAllOn(fn: (view: View) => BooleanValueSource): this

    /** Executes the select query that returns one or no result from the database */
    executeSelectNoneOrOne(): Promise<RESULT | null>
    /** 
     * Executes the select query that returns one result from the database.
     * If the database returns no result, the promise is rejected.
     */
    executeSelectOne(): Promise<RESULT>
    /** Executes the select query that returns zero or many results from the database */
    executeSelectMany(): Promise<RESULT[]>
    /** 
     * Executes the select query that returns zero or many results from the database.
     * It sends two queries: one to get the data from the database, 
     * and another one to get the count of all data without the limit and the offset. 
     */
    executeSelectPage(): Promise<{ data: RESULT[], count: number }>
    /** 
     * Executes the select query as a select page, including extra properties in the resulting object.
     * If the object provided by argument includes the property count, the query that counts the data is omitted and
     * this value is used. If the object provided by argument includes the property data, the query that extracts 
     * the data is omitted and this value is used.
     */
    executeSelectPage<EXTRAS extends {}>(extras: EXTRAS): Promise<{ data: RESULT[], count: number } & EXTRAS>
    
    /**
     * Uses a select query as a view in another select. 
     * This select is included as a with clause in the final sql.
     * 
     * @param as name of the with clause in the final query (must be unique per final query)
     */
    forUseInQueryAs(as: string): View

    /**
     * Uses a select query as an inline query value in another select. 
     */
    forUseAsInlineQueryValue(): AnyValueSource

    /**
     * Uses a select query as an inline object array value in another select. 
     */
    forUseAsInlineAggregatedArrayValue(): AggregatedArrayValueSource<this>
    
    /** Returns the sql query to be executed in the database */
    query(): string
    /** Returns the required parameters by the sql query */
    params(): unknown[]

    /** After a compound operator it only accepts beforeQuery, afterQuery, beforeWithQuery, afterWithQuery, queryExecutionName and queryExecutionMetadata */
    customizeQuery(customization: {
        afterSelectKeyword?: RawFragment
        beforeColumns?: RawFragment
        customWindow?: RawFragment
        beforeOrderByItems?: RawFragment
        afterOrderByItems?: RawFragment
        beforeQuery?: RawFragment
        afterQuery?: RawFragment
        beforeWithQuery?: RawFragment
        afterWithQuery?: RawFragment
        queryExecutionName?: string
        queryExecutionMetadata?: unknown
    }): this
}
```

```typescript
/**
 * Modes of sorting in an order by.
 * If the database doesn't support one of them, it is emulated.
 */
type OrderByMode = 'asc' | 'desc' | 'asc nulls first' | 'asc nulls last' | 'desc nulls first' | 'desc nulls last' | 'insensitive' |
                   'asc insensitive' | 'desc insensitive' | 'asc nulls first insensitive' | 'asc nulls last insensitive' | 
                   'desc nulls first insensitive' | 'desc nulls last insensitive'
```

```typescript
/**
 * Select projection of the value that will be retrieved from the database.
 * 
 * It must be an object where the name of the property is the name of the resulting property
 * and the value is the ValueSource where the value will be obtained.
 */
type SelectValues = { [columnName: string]: AnyValueSource }
```

What a select can compute comes from the [connection](connection.md), which has the aggregate functions (`count`, `sum`, `stringConcat`, `aggregateAsArray`...), the aggregate fragments (`aggregateFragmentWithType`, `buildAggregateFragmentWithArgs`, `buildAggregateFragmentWithArgsIfValue`, `buildAggregateFragmentWithMaybeOptionalArgs`) and the arguments of the reusable fragments (`arg`, `valueArg`).
