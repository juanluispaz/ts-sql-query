# The nodes of the value sources

This folder is the run time of the value sources: how each one is written in SQL and what it reaches in the tree of
the query. A value source has two axes apart:

- **Its data type** is its class, in [`src/typeSystem/`](../typeSystem/README.md): `column('price', MoneyType)` is a
  `MoneyType`, `int.add(0.5)` a `DoubleType`. The class has the methods (`equals`, `concat`, `add`, ...), and it is
  where a new data type goes.
- **Its node** is how it was made: a constant, a column, a function of another value source, a fragment of SQL, an
  aggregate, a select used as a value, ... It says how the value source is written (`toSql`) and what it reaches
  (the tables, the `with`s, the aggregates, ...). It is what this folder has.

The two axes don't depend on each other: `price.add(1)` and `quantity.add(1)` have the same node with different data
types, and `price` and `price.abs()` the same data type with different nodes. Read the README of the type system
first; this one says how the nodes are made and why.

The value sources are created by the classes of the data types, by
[`src/tables/columnsFrom.ts`](../tables/columnsFrom.ts) (the columns of a `with` or of a compound select), and by the
rest of the library (the connections, the query builders, the SQL builders, the tables) with the creation of the node
it wants, imported from the file of that node: `newSqlOperationConstValueSource` and `createStaticBoolean`
([`constants.ts`](./constants.ts)), `createFragment` ([`fragments.ts`](./fragments.ts)), `newAggregateFunctions1ValueSource`
([`aggregateFunctions.ts`](./aggregateFunctions.ts)), ... The creations called from outside the nodes return `any`:
the run time is not typed by the data type, and the code that calls them declares what it creates. Which node a value
source has is asked to [`nodeQuestions.ts`](./nodeQuestions.ts) (`isColumn`, ...); the SQL builder asks the class of the part it receives. Some modules
import a file of this folder for something else:

- [`adaptedTypeClass.ts`](./adaptedTypeClass.ts), the class of a value source with its type adapter: the connections
  (`AbstractConnection`, `connectionMembers.ts`), the query builders, the SQL builders (and their
  `TypeAdapterContextImpl.ts`), `src/tables/` (`tableOrViewMembers.ts` for the columns of the tables, `columnsFrom.ts`) and
  `src/typeSystem/temporalOptions/durationTotal.ts`, to give a value its class or read the one it has;
- [`ValueSourceNode.ts`](./ValueSourceNode.ts) (`asNodeValueSource`, ...) and [`valueSourceRoot.ts`](./valueSourceRoot.ts)
  (`isValueSource`): `AbstractConnection`, `src/tables/columnsFrom.ts`, `src/typeSystem/temporalOptions/durationTotal.ts` and
  the classes of the temporal data types;
- [`queryPart.ts`](./queryPart.ts), the protocol of the parts of a query (see below): every layer that walks or writes
  a query;
- [`column.ts`](./column.ts) (`newDBColumn`): `src/tables/columnsFrom.ts`, which creates the columns of a `with`
  and of a compound select; [`dataTypeClassOf.ts`](./dataTypeClassOf.ts): `AbstractConnection` (`computedTypeClassOf`);
- [`durationOfFields.ts`](./durationOfFields.ts): the SQL builders, which write the fields given to an operation of
  Temporal (`durationFieldsOf`, `withFieldsOf`), and `AbstractConnection` (`durationFieldNames`);
- the SQL builders, for what they write from the node of a value source: `dateOfCalendarValue`
  ([`dateOfCalendarValue.ts`](./dateOfCalendarValue.ts)), `reusedConstOf` ([`constants.ts`](./constants.ts)), the
  fields of an operation (the classes `SqlOperation0Node`, `SqlOperation2Node` and the bases of the operations of
  [`operations.ts`](./operations.ts)) and, on PostgreSQL, the node of the no-op of `asOptional` (`NoopNode`).

## The node is the state of a value source

```ts
abstract class ValueSourceNode extends QueryPart {
    valueSource: NodeValueSource          // the value source of this node
    optionalType: OptionalType
    abstract toSql(sqlBuilder, context, forceTypeCast): string
    ...
}
```

A value source keeps everything the library knows of it under one key, `[impl]` ([`impl.ts`](./impl.ts)): its node,
an instance of a class of node ([`ValueSourceNode.ts`](./ValueSourceNode.ts)) with the fields of that kind of node
(`operation`, `receiver`, `value`, ...), its optionality, and the protocol of the parts of a query with plain names
(`toSql`, `addWiths`, ...): the node is a `SqlPart`, and it is what the SQL builder receives, never the value source.
The node knows its value source (`valueSource`, which the value source sets
when it is created with it), for what needs its class or the value source itself (a column registers itself in the
required columns). A method of a class of the user, whatever its name, never collides with what the library keeps.

So the data type and the node can be combined freely without a class for each pair: the class of the value source is
the one of its data type, and its node is the object under its `[impl]`. Which node a value source has is a question
to the class of its node: of a value source the user holds, through [`nodeQuestions.ts`](./nodeQuestions.ts)
(`isColumn(vs)` is `vs[impl] instanceof ColumnNode`); of a part the SQL builder receives, directly
(`part instanceof ColumnNode`).

The reference to a column of a select, used in the `having` (`createSelectColumnReferences` of the data of the select), is a
value source of the class of the column with a node of its own ([`selectColumnReference.ts`](./selectColumnReference.ts)):
it is written as the select list writes the column, a value also when the column is a condition (`isCondition` of [`nodeQuestions.ts`](./nodeQuestions.ts)), and
reaches what the column reaches.

Each kind of node has two things, side by side in its file:

| What | Example | What it is |
|---|---|---|
| Its class | `SqlOperation0Node` | its fields, written in its constructor, how it is written and what it reaches; `SqlOperation0ValueSource` (`ValueSourceOf<SqlOperation0Node>`) is a value source with that node |
| Its creation | `newSqlOperation0ValueSource(operation, valueSource, typeClass, optionalType)` | creates the value source with `newValueSource(typeClass, new SqlOperation0Node(...))` of [`ValueSourceNode.ts`](./ValueSourceNode.ts) (`new` of `typeClass`, the class of the result with its type adapter, see below, with its node) |

## What a node does

| Method | What it answers |
|---|---|
| `toSql`, `toSqlForCondition` | the SQL of the value source, as a value and where a condition goes |
| `operationName` | the operation it writes, which decides its parentheses: an `OperationName`, an operation of the SQL builder or one of the methods it writes a part with that isn't one (the aggregated array of a value, the name and the alias of a table in a raw fragment) |
| `dataTypeOfItsParameter` | the data type of the parameter its SQL is, alone: a const of a value, or a node that writes the SQL of one as it is (`asOptional`, `allowWhen`, a fragment that is only `${x}`, a virtual column); the SQL builder asks it of a term of the group by and the order by, where a driver that writes the value in the SQL would make a number a position ([sqlBuilders, "A value alone in the group by or the order by"](../sqlBuilders/README.md#a-value-alone-in-the-group-by-or-the-order-by)) |
| `writesAComparisonAsCondition`, `writesAComparison` | its SQL as a condition, or as a value, is a comparison the SQL builder adds without parentheses (a boolean column stored with other values, a fragment of only that column): it is wrapped as an operand. A node that writes the SQL of another one (`asOptional`, `allowWhen`, a virtual column) answers these and `operationName` as that one |
| `addWiths` | the `with`s the query needs because of it |
| `registerTableOrView`, `registerRequiredColumn` | the tables and the columns it uses: an optional join is written only when something uses it |
| `getOldValues`, `getValuesForInsert` | the old values of an update or the values of an insert it refers to |
| `isAllowed` | whether the query is allowed (`allowWhen` / `disallowWhen` anywhere inside it) |
| `contains` | whether it has what a search looks for: an aggregate (the group by, the having, an aggregate inside an aggregate), or a select (see [The walks](#the-walks)) |
| `isConstValue`, `getConstValue` | whether it is a constant, and which |

`ValueSourceNode` is what a node does when it doesn't say otherwise: it reaches nothing, it is written for a condition
as for a value, it is not a constant, and it has an aggregate only when the user declared it one (`isAggregate`, an
aggregate fragment). Its `toSql` is abstract: every node writes its own. `ReceiverNode` is the same for a node that
wraps another value source, its receiver: it keeps the node of its receiver (`receiver`) and reaches what it reaches;
the SQL builder still receives value sources, `receiver.valueSource`. A node extends one of them and overrides what it
changes:

```ts
class SqlOperation0Node extends ReceiverNode {
    toSql(sqlBuilder, context) { return sqlBuilder[this.operation](context, this.receiver.valueSource) }
}
```

**A node classifies its operands once, when it is created**: it keeps the node of its receiver, and the part of a
value operand (`valuePart`, from `queryPartOf` of [`queryPart.ts`](./queryPart.ts): the `[impl]` of an object of the
library, or nothing for a value of the user). Its walks ask those parts, never the value source nor the value: a walk
doesn't read the `[impl]` of a value source of many classes (a slow read in V8), nor asks `instanceof` of a value
again. An operand that is always a value source (the one of an aggregate function) is kept as its node, typed so from
its creation; so is the first operand of the operations of two operands whose first one is always a value source (the
other value of a difference, the zoned date and time a wall clock refers to): `SqlOperationOfPart2Node` of
[`operations.ts`](./operations.ts), which the SQL builder receives typed as a part (`SqlOperationOfPart2`). Another
operation reached by its name receives its operands as `unknown`, and the SQL builder asks `instanceof SqlPart` where it
writes one (a field of the query of a duration, an operand that may be null when the query runs), never a cast
([CONVENTIONS §1.4](../CONVENTIONS.md#1-library-objects-and-their-protocol)).

Every node with a receiver extends `ReceiverNode`; a node with operands besides its receiver (the operations of one or
two operands, `in`, `valueWhenNoValue`) overrides how it reaches both. The operations that disappear without a value
(`*IfValue`) extend the base of their operation (`SqlOperation1BaseNode`, ...) and not its class, so a question for the
class of the operation doesn't take them for it; they override only `reach`, which each walk of the base asks first:
everything, only the receiver, or nothing. A node that keeps a list of parts (the parameters of a fragment, the parts of
the list of an `in`, the fields of a duration, the columns of an aggregate as array, flattened when it is created) walks
it with the functions of the list of `queryPart.ts` (`addWithsOfAll`, `isAllowedInAll`, `oldValuesOfAny`, ...).

A few methods of a value source depend on its node and not only on its data type. The node says it in a **hook**, a
method of `ValueSourceNode` whose answer `undefined` is the general form, which the method of the value source makes (it
creates another node, which `ValueSourceNode.ts` can't import); the method asks the hook first:

| Hook | Who has it | Method that asks it |
|---|---|---|
| `valueWhenNoValue` | the neutral condition | `valueWhenNoValue` |
| `asRequiredInOptionalObject` | a column (it stays a column), an aggregate as array | `asRequiredInOptionalObject` |
| `withOptionalType`, `asNull`, `projectingOptionalValuesAsNullable` | the aggregates as array | `useEmptyArrayForNoValue`, `asOptionalNonEmptyArray`, `onlyWhenOrNull`, `ignoreWhenAsNull`, `projectingOptionalValuesAsNullable` |
| `allowWhen` | the aggregates as array, and the name of a table in a raw fragment | `allowWhen`, `disallowWhen` |

## The root: `ValueSourceRoot`

[`valueSourceRoot.ts`](./valueSourceRoot.ts) has the class every value source is an instance of at run time, a
`SqlPart` (see [the protocol of the parts of a query](#the-protocol-of-the-parts-of-a-query)):

- its only field, `[impl]`, its node, written by assignment in its constructor (its data type is its class). The
  optionality, the shape of the elements of an aggregated array (on the aggregated arrays and on what keeps one,
  `keepAggregatedArrayShape`: `allowWhen`, the column of a `with`, ...) and `isAggregate` (only what the user
  declared an aggregate, an aggregate fragment; the aggregates of the library say it in their node, `contains`)
  are fields of every node;
- its type adapter, `typeAdapterOfValueSource(valueSource)`, read from its class: a value source with a type adapter is an instance of a
  subclass of the class of its data type that carries the adapter, created once for each class and adapter
  ([`adaptedTypeClass.ts`](./adaptedTypeClass.ts)). A creation receives only that class, already carrying its
  adapter: its caller builds it with `adaptedTypeClassOf(<class of the data type>, <adapter>)`; `typeClassOf` and
  `sameTypeClassOf` give the class without the adapter. The subclass only carries the adapter: the conversions of a
  value (the type adapter, then the statics of the class of its data type, `transformValueToDB`, ..., in `BaseType`,
  then the type adapter of a requested type, then the connection) are the chain of `NextTypeAdapter`
  (`src/sqlBuilders/TypeAdapterContextImpl.ts`), where the SQL builder and the query builders start them;
- the delegation of each method of the protocol to its node;
- `isConstValue`, `getConstValue`, `allowWhen` and `disallowWhen`, which every value source has;
- the functions of the methods two families of data types declare (`asRequiredInOptionalObjectOf`,
  `onlyWhenOrNullOf`, `ignoreWhenAsNullOf`), which the classes call.

`BaseType`, the root of the classes of the data types, extends `ValueSourceRoot` through a cast TypeScript doesn't see
(`ValueSourceRoot as unknown as abstract new () => object`): every value source has these fields and methods at run
time, and the public types and the `.d.ts` have only what the classes declare.

## The protocol of the parts of a query

[`queryPart.ts`](./queryPart.ts) has, in one module, what every part of a query answers and how the library recognises
one (the rules are in [`src/CONVENTIONS.md`](../CONVENTIONS.md#1-library-objects-and-their-protocol)):

- **`LibraryObject`** is the root of every object of the library the user holds: `ValueSourceRoot`, `TableOrViewRoot`,
  `AbstractQueryBuilder`, `RawFragmentImpl` and `DefaultImpl`. It has no member: a table, a view, values or a `with`
  extends it, and a name on its prototype would be a name their columns, groups and keys can't take.
- **`QueryPart`** has the walks of a query (`addWiths`, `registerTableOrView`, `registerRequiredColumn`,
  `getOldValues`, `getValuesForInsert`, `isAllowed`, `contains`) with their neutral answer: nothing added, allowed,
  nothing found ([The walks](#the-walks)). It is the class of the object under the `[impl]` of an object of the library
  ([`impl.ts`](./impl.ts)): the node of a value source, and the `TableOrViewImpl` of a table, a view, values or a
  `with` (see [tables](../tables/README.md#what-a-source-is-at-run-time)). A class overrides the walks where it
  reaches something.
- **`SqlPart`** extends `QueryPart` with what writes its own SQL (`toSql`, `toSqlForCondition`, which is `toSql`
  unless the part says otherwise, and `operationName()`, the operation it writes, which decides its parentheses): the
  node of a value source (`ValueSourceNode`), the data of a query (`QueryData`), the `[impl]` of a raw fragment
  (`RawFragmentPart`) and of `Default` (`DefaultPart`, one part shared by every `Default`), and the operands the SQL
  builder wraps while it writes (`ZonedTextInstantOperand`, `UuidTextAsTextOperand`, `OrderByEntryOperand`), which the
  user never holds. **The SQL builder receives parts**: its operations take a `SqlPart` as their receiver, and a part or a
  value as an operand; while it writes, it asks `instanceof` of the class of the part (`ValueSourceNode`, `ColumnNode`,
  `ConstNode`, ...), a short chain of prototypes, never of the value source, and reads the class of the data type
  from the node (`node.valueSource`).
- **A value is classified once, where it enters**: `operandOf(value)` is the `[impl]` of an object of the library, or
  the value as it is, which goes to the database as a parameter. A node classifies its operands when it is created (the
  elements of the list of an `in` with `operandsOf`, which copies the user's array only when one of them is an object of
  the library), a fragment, a function call and a raw fragment their parameters, and the duration of fields of the
  query its fields. What the SQL builder reads from what the user declared (a projection, a group by, an order by, the
  values of a set or of a row of values) is a value source or a value of the user: it asks `isValueSource` there, passes
  `nodeOf(...)` to what writes it, and classifies the values of a set or a row in `appendSetValue`. `classOf`
  rejects a part at compile time: the class of the data type of a part is the one of its `valueSource`.
- **The questions that decide** look at the class, never at a property of the value: `queryPartOf(value)` and
  `sqlPartOf(value)` give the part of an object of the library (or of a part), `isSelectQuery(value)`
  ([`inlineSelect.ts`](./inlineSelect.ts)) recognises a select by the class of its data, `SelectQueryData` (`selectDataOf`: the data, or the `[impl]` of the query the user holds), and the walks
  over anything a query keeps (`addWithsOf(value, sqlBuilder, withs)`, ...) ask only its part; any other value
  reaches nothing. A value of the user is never taken for an object of the library, whatever methods or keys it has: a
  `toSql` of its own, a JSON with `operation`, a `Proxy` that throws on an unknown key or a spread of a value source all
  go to the database as a value.

The module imports nothing at run time: classes of several folders extend its classes while they load, and an import
cycle would leave one without its base (`ModuleLoadOrder.test.ts` checks the extends). A value source, a table, a view,
values, a `with`, a query (its data), a raw fragment (`RawFragmentPart`) and `Default` (`DefaultPart`, one part shared by
every `Default`) keep their state apart, under `[impl]`.

## The walks

A walk goes over the parts of a query without writing it, and answers one question; each part answers for itself and
asks its own parts. There are four kinds:

| Walk | Kind | What it answers |
|---|---|---|
| `addWiths` | gathers | the `with`s the query needs |
| `registerTableOrView` | gathers | the tables and views it reads: an optional join is written only when something uses it |
| `registerRequiredColumn` | gathers | the columns of some tables it reads (`onlyForTablesOrViews`) |
| `getOldValues`, `getValuesForInsert` | the first that finds | the old values of an update, the values of an insert |
| `isAllowed` | all agree | every `allowWhen` / `disallowWhen` inside it is open |
| `contains` | one finds | it has what a search looks for |

**Each walk receives the SQL builder of the query**, in its light form `SqlBuilderForWalks` (`isValue`, which the
`*IfValue` operations ask to know whether a value counts as given, a decision of the connection; and
`aggregatesOfTheSelectFound`, below), **and what changes it is said in the call**: a walk with variants takes a
literal, always given (never optional: an override that forgot it would lose the variant without an error), which a
part passes on unchanged unless it is the boundary where it changes. No object is made for a walk, neither per query
nor per connection.

- **`registerTableOrView(sqlBuilder, tables, tablesOfTheWalk)`**: `'asWritten'`, the tables the parts are written
  with; or `'originsOfWithColumns'`, where a column of a `with` registers the tables its value comes from instead of
  the `with`, which rule 2 of the projections asks (`allValuesFromSameLeftJoin`; see
  [tables, "The columns of a with"](../tables/README.md#the-columns-of-a-with)).
- **`registerRequiredColumn(sqlBuilder, columns, onlyForTablesOrViews, columnsOfTheWalk)`**:

  | `ColumnsOfTheWalk` | A column outside an aggregate | An aggregate | A reference to a column of the select | Inside a select of the having |
  |---|---|---|---|---|
  | `'all'` | registered | its columns are walked | its value is walked | the same |
  | `'outsideAggregates'` (the columns a group by must have) | registered | not walked | its value is walked | the same |
  | `'havingOverADerivedTable'` | registered | registers itself as an aggregate of the select | nothing: a column of the derived table | `'havingOverADerivedTableInsideASelect'` |
  | `'havingOverADerivedTableInsideASelect'` | registered | registers itself when it reads some table, and only tables of the select | nothing | the same |
  | `'aggregatesOfTheSelectInsideASelect'` | registered | not walked, not registered | nothing | `'aggregatesOfTheSelectInsideThisSelect'` |
  | `'aggregatesOfTheSelectInsideThisSelect'` | registered | as `'havingOverADerivedTableInsideASelect'` | nothing | the same; a select takes all of its outer tables |

  The four last are the walks of a having written over a derived table
  ([sqlBuilders, "The having over a derived table"](../sqlBuilders/README.md#the-having-over-a-derived-table)): an
  aggregate of the select registers itself in `aggregatesOfTheSelectFound()` of the SQL builder
  (`registerAggregateOfTheSelect` of `ValueSourceNode.ts`), which whoever walks reads and empties; the select changes
  the literal when it walks its inside (`columnsInsideASelect` of `queryBuilders/SelectQueryBuilder.ts`) and gives its
  inside, as the tables to look at, its outer tables among those it was given (all of them in
  `'aggregatesOfTheSelectInsideThisSelect'`).
- **`isAllowed(sqlBuilder, referencesToTheSelect)`**: `'allowed'`; or `'notAllowedInsideASelect'`, which a select
  changes to `'notAllowed'` inside it, where a reference to a column of the select answers false: the question whether
  the having refers to a column of the select inside a select, which `isAllowed` answers because it reaches every
  part, also the select of a `with` and the table of a column, which `contains` doesn't walk.

`addWiths`, `getOldValues` and `getValuesForInsert` have no variant. A list of parts is walked with the functions of
the list (`addWithsOfAll`, `containsInAny`, ...), anything a query keeps with the functions of a value
(`addWithsOf(value, sqlBuilder, withs)`, `containsIn`, ...), the columns of a query with those of
[`tables/queryColumns.ts`](../tables/queryColumns.ts) (`queryColumnsContain`, ...).

### Searches

`contains(sqlBuilder, search)` answers whether the part has what a search looks for. A `Search` says what the walk does
at each boundary, one constant of `queryPart.ts` per question, so the call reads the question
(`node.contains(this, aggregatesOfThisQuery)`):

| Search | At an aggregate | At a select inside the part | Asked by |
|---|---|---|---|
| `aggregatesAlsoInsideSelects` | found | looked into | the count of a select page, `groupByNonAggregatedColumns` (a subquery that aggregates its own rows), SQLite's distinct of an exact decimal, the columns of the select walked for an aggregate of the select inside a select |
| `aggregatesOfThisQuery` | found | not looked into: it aggregates its own rows | `groupByNonAggregatedColumns`, the aggregated array of a select of aggregates without group by, a term of the group by that can't go in an outer apply |
| `aggregatesOrSelects` | found | found | a term of the group by with a select (the outer apply of Oracle and SQL Server, MySQL's group by position) |

A select used as an aggregated array is an aggregate of its own rows: found unless the search doesn't look into
selects. A new question is a new constant; a new kind of boundary is a field of `Search`, which every constant then
has to decide. The object is one constant of the module: a search makes nothing per query nor per connection.

## A value source for TypeScript and at run time

TypeScript and the run time see a value source apart, and neither carries the other's members:

- **For TypeScript** a value source is its data type with its source and its optionality (`ValueSource<SOURCE, TYPE,
  OPTIONAL_TYPE>`, see the README of the type system): the NType, `[source]`, `[valueType]`, `[optionalType]` and the
  mark `[valueSource]` of `AnyValueSource`, which a data type or a condition doesn't have. They are members of
  the types only: no value source has them at run time.
- **At run time** it is a `NodeValueSource` ([`ValueSourceNode.ts`](./ValueSourceNode.ts)): an instance of the class of its
  data type (which says its type adapter) with its node under `[impl]`; the node keeps its optionality and the fields of
  its operation. The node of a column is a `ColumnNode` ([`column.ts`](./column.ts)), with its name, its table and the
  marks its table gave it. `asNodeValueSource(valueSource)` and
  `asDBColumnValueSource(column)` give that view of a value source of the public types, of a condition (which
  TypeScript doesn't take for a value source) or of `this` in a method of a class (which TypeScript sees as its data
  type, `AnyType`).
- **Whether a value is a value source** is a question to its class: `isValueSource(value)` is
  `value instanceof ValueSourceRoot` (a `Proxy` of a value source is one too: `instanceof` goes through the prototype
  of its target). Which node it has, [`nodeQuestions.ts`](./nodeQuestions.ts) answers (`isColumn`, ...).

`NodeValueSource` and `ValueSourceRoot` declare the mark `[valueSource]` for TypeScript (the class with
`declare`, which creates nothing): the value source of the run time goes back to the positions of the public types (the
columns a query uses, the columns of a `with`).

## How a method of a data type creates its result

A method of a class doesn't see the fields of the run time, so it passes `this` to the functions of the nodes, which
take it as its data type (**`AnyType`**, of `src/typeSystem/base.ts`), what TypeScript sees in a method of a class; the
function reads the fields with `asNodeValueSource`. The class says the operation, its operands and the class of the result, with its type adapter,
and its optionality:

```ts
add(value: any): any {
    return operation1(this, 'add', value, computedTypeClassOf(this))
}
```

**The type adapter of a result** is decided by the method, by what the operation gives
([`adaptedTypeClass.ts`](./adaptedTypeClass.ts)):

- a value of one of its operands (`valueWhenNull`, `nullIfValue`, `max`, `anyValue`, `minValue`, `asOptional`, `allowWhen`, a
  `*WhenNoValue`, `collate`): the type adapter of the receiver as it has it, with its SQL data type (`keptClassOf`);
  a fallback of another SQL data type keeps only its conversions;
- a value computed from the receiver, of its data type: a number (`add`, `subtract`, `multiply`, `modulo`, `abs`,
  `ceil`, `floor`, `round`, `roundn`, the `divide` of a `RealsType`, `sum`) or a Temporal value (`add`, `subtract`,
  `round` and `with` of a date or a time, `negated` and `abs` of a duration, ...): the conversions of its type adapter, without its SQL data type
  (`computedClassOf`; `computedTypeClassOf(this)` of [`dataTypeClassOf.ts`](./dataTypeClassOf.ts) is it in the class
  `typeClassOf(this)` gives): a value computed from a column is not a value of that column;
- the operations of a text that give a new text (`concat`, `substr`, `replaceAll`, `trim`, `toLowerCase`, ...): not the
  type adapter of the receiver, which says how the stored value is written, and a piece of it is not that value; only
  whether it is a large object or a national text, when one of its texts is (`computedTextClassOf`, an adapter of
  the library that has only that SQL data type);
- a date and time declared without a zone in the database (`timeZone: 'none'`) given as another data type of the same
  value (`toLocalDateTime` and `toInstant` of a plainDateTime, `toInstant` of a localDateTime): that SQL data type, so the operations on it write it as it is
  too (`wallClockClassOf`);
- anything else, none: a comparison, `length`, `sign`, the mathematical functions, an `as*`, `average`, `count`,
  `stringConcat`.

With two operands the receiver decides; the type adapter of the other one is never taken. A value given to an operation
is converted with the class of the result when the result is of the data type of the receiver, and with the one of the
receiver otherwise (a value compared with a column takes the column's); a number without a unit (the factor of
`multiply`, the divisor of `divide`, the decimals of `roundn`, the exponent of `power`, the base of `logn`, the
argument of `atan2`) with the data type of the receiver, without its type adapter. Those operations are the Set
`scalarOperations` of [`operations.ts`](./operations.ts): a new operation whose operand is such a number goes in it, or
its operand is converted by the rule above, with the type adapter of the result or of the receiver.

- **The creations** (`newSqlOperation1ValueSource`, `newSqlOperation1ValueSourceIfValueOrNoop`, `newSqlOperationInValueSource`,
  `newNoopValueSource`, ...) take the value source they apply to as `AnyType | NodeValueSource`: a class
  passes `this`, a node or the code outside the nodes another value source.
- **The operands** ([`operands.ts`](./operands.ts): `getOptionalType2`, `getOptionalType3`, `getRequiredType2`,
  `getOptionalTypeOfIn`, `getOptionalTypeN`) take the receiver the same way. `intOperandIsDouble` there answers
  whether an int with an operand gives a double, for the operations of the numbers and `valueWhenNull`.
- **The class of the result**: `typeClassOf` and `sameTypeClassOf` ([`dataTypeClassOf.ts`](./dataTypeClassOf.ts)) take a
  data type (`this`) or a `NodeValueSource`; the class of a data type that
  extends the receiver's (the boolean of a condition, the int of `sign`) comes from the registry of the data types
  (`src/typeSystem/dataTypeRegistry.ts`).
- **An operation of the receiver with its own optionality and type adapter**: `operation0(this, operation, typeClass)`,
  and `operation1(this, operation, value, typeClass)` with those of the receiver and the value
  ([`operations.ts`](./operations.ts)).
- **The methods two families share**: `asRequiredInOptionalObjectOf`, `onlyWhenOrNullOf`, `ignoreWhenAsNullOf`
  ([`valueSourceRoot.ts`](./valueSourceRoot.ts)), and `priorOf` (`operations.ts`).

A method that passes a field of the receiver itself (its optionality or its type adapter where no function above takes
them, its node for a hook, its type to decide a promotion) reads it with `const vs = asNodeValueSource(this)`:
`asOptional` and `valueWhenNull` of `NullableType` are examples.

## The files

| File | What it has |
|---|---|
| [`impl.ts`](./impl.ts) | `impl`, the key of the state of an object of the library the user holds, and `HasImpl<I>`; it imports nothing |
| [`queryPart.ts`](./queryPart.ts) | The protocol of the parts of a query: `QueryPart`, `SqlPart`, `LibraryObject`, `queryPartOf`, `sqlPartOf`, `operandOf`, `operandsOf`; what the walks are given (`Search` and its constants, `TablesOfTheWalk`, `ColumnsOfTheWalk`, `ReferencesToTheSelect`) and the walks over any value (`addWithsOf`, `isAllowedIn`, `containsIn`, ...) and over a list of parts (`addWithsOfAll`, `isAllowedInAll`, `containsInAny`, ...) |
| [`ValueSourceNode.ts`](./ValueSourceNode.ts) | `ValueSourceNode` and `ReceiverNode`, the bases of the nodes; `NodeValueSource` (a value source at run time) and `ValueSourceOf<NODE>`; `AggregatedArrayShape`; `newValueSource`, `newValueSourceLike`, `copyOfNode`, `asNodeValueSource`, `keepAggregatedArrayShape` |
| [`valueSourceRoot.ts`](./valueSourceRoot.ts) | `ValueSourceRoot` (a `SqlPart` that asks its node for everything), `isValueSource`, and the functions of the methods two families share |
| [`dataTypeClassOf.ts`](./dataTypeClassOf.ts) | the class of the data type of a value source, and how a class creates one |
| [`adaptedTypeClass.ts`](./adaptedTypeClass.ts) | the subclass of the class of a data type that carries a type adapter (`adaptedTypeClassOf`), kept in the adapter, and what is read of a class (`classOf`, `unadaptedClassOf`, `typeAdapterOf`, `sqlDataTypeOf`) or of a part of the SQL when it is a node of a value source (`classOfPart`, `sqlDataTypeOfPart`); the class of a result that keeps the adapter of its receiver (`keptClassOf`) or only its conversions (`computedClassOf`), of a text computed from a large object or a national text (`computedTextClassOf`), and of a date and time declared without a zone given as another data type (`wallClockClassOf`) |
| [`operands.ts`](./operands.ts) | the optionality and the type adapter of an operation from those of its operands |
| [`constants.ts`](./constants.ts) | a constant, the functions without operands (`currentDate`, `true`, `exists`, ...), a sequence, a null |
| [`operations.ts`](./operations.ts) | the functions and the operators of a value source with zero, one or two operands (`valueWhenNull`, `is` and `isNot` too), `in`, `collate`, `isNull`, the no-op of `asOptional`, `operation0` / `operation1` (an operation of the receiver with the class of its result) |
| [`ifValue.ts`](./ifValue.ts) | the operations that disappear without a value (`*IfValue`), the neutral, and `valueWhenNoValue` / `trueWhenNoValue` / `falseWhenNoValue` |
| [`allowWhen.ts`](./allowWhen.ts) | a value source guarded by `allowWhen` / `disallowWhen` |
| [`booleanAsValue.ts`](./booleanAsValue.ts) | a boolean written in a fragment as its value (`booleanAsValue` of the connection of Oracle and SQL Server) |
| [`fragments.ts`](./fragments.ts) | a fragment of SQL, a call to a function of the database, a virtual column made with a fragment |
| [`aggregateFunctions.ts`](./aggregateFunctions.ts) | the aggregate functions (`count`, `sum`, `max`, `stringConcat`, ...) |
| [`aggregatedArrays.ts`](./aggregatedArrays.ts) | the aggregates as array (a select used as an aggregated array, `aggregateAsArray`, ...), guarded or not, and the null that replaces them |
| [`inlineSelect.ts`](./inlineSelect.ts) | a select used as a value |
| [`QueryData.ts`](./QueryData.ts) | `QueryData`, the base of the data of a query (the part a query keeps under `[impl]`, which its SQL builder reads: the SQL builder, the columns, the SQL kept once written and its params), and `SelectQueryData`, the base of the data of a select. They live here, and not with the query builders, because this layer asks whether a value is a select (`selectDataOf`); the module imports nothing at run time but the protocol, so that it can be loaded while the data types load |
| [`selectColumnReference.ts`](./selectColumnReference.ts) | the reference to a column of a select, used in its having |
| [`column.ts`](./column.ts) | a column of a table, a view or values, and its marks (`asPrimaryKey`, ...) |
| [`durationOfFields.ts`](./durationOfFields.ts) | the fields given to an operation of Temporal, some of them values of the query: a duration that an operation adds (`add({ days: tInvoice.graceDays })`), or the fields that `with` puts in place of the ones of a value |
| [`dateOfCalendarValue.ts`](./dateOfCalendarValue.ts) | the date a month of a year or a day of a month was taken from (`toPlainYearMonth`, `toPlainMonthDay`), which the SQL builder uses in its place |
| [`nodeQuestions.ts`](./nodeQuestions.ts) | whether a value the user holds is a value source of one node (`isColumn`, `isAggregateValueAsArray`, `isIfValueAlwaysNoop`, `isSelectColumnReference`), and whether one is written as a condition (`isCondition`: the boolean of a condition that isn't a reference to a column of a select), for the rest of the library; the SQL builder asks the class of the part it receives |
| [`fragmentBuilders.ts`](./fragmentBuilders.ts) | the builders of the fragments of the connection (`FragmentQueryBuilder`, `FragmentFunctionBuilder` and their forms with `IfValue` and optional arguments): they create value sources from SQL |
| [`Default.ts`](./Default.ts) | `Default`, `default` as the value of a column in an insert or an update: `defaultObject`, the one `Default` every connection returns, and `DefaultPart`, its `[impl]`, which writes it |
| [`RawFragment.ts`](./RawFragment.ts) | `RawFragment<SOURCE>`, the type of a fragment of SQL without a data type (`connection.rawFragment`) |
| [`RawFragmentImpl.ts`](./RawFragmentImpl.ts) | `RawFragmentImpl`, the raw fragment the user holds, and `RawFragmentPart`, its `[impl]` (see [Raw fragments](#raw-fragments)) |
| [`tableOrViewRawFragment.ts`](./tableOrViewRawFragment.ts) | the name or the alias of a table in a raw fragment, guarded or not: the only value source without a data type, an instance of `ValueSourceRoot` itself |

How a value source is written for each database is the SQL builder's (`sqlBuilder.abs(...)`, ...): a node says which
operation it is and passes its parts, and never writes the SQL of a database.

## Raw fragments

`RawFragmentImpl` is `connection.rawFragment\`...\``: SQL without a data type, with value sources and queries inside,
created by `rawFragment` of the connection. It is not a value source (it has no node): it can't be projected nor
compared, and goes in an order by, the hooks of `customizeQuery`, a table customization and `onConflictOnConstraint`.
Its template and its parameters are in its `[impl]`, a `RawFragmentPart`. It is written by `rawFragment` of the SQL builder, and reaches what its parameters reach. The SQL builder recognises
it with `instanceof` where it must (on a database that doesn't take an expression in the order by of a compound
select, a fragment with parameters there makes the select written over a wrapper). The name or the alias of a table
inside a raw fragment is a value source of its own, in [`tableOrViewRawFragment.ts`](./tableOrViewRawFragment.ts).

## The builders of fragments

**`FragmentQueryBuilder`** is what `fragmentWithType(...)` returns: its `sql` tag creates a value source of a fragment
(`createFragment`) with the class of the data type, the optionality and the adapter given. `FragmentFunctionBuilder`
(`buildFragmentWithArgs`) makes a function whose arguments that aren't value sources become constants of the type of
their `Argument`. A value source given to a required argument can be of any optionality but `optional` (a required
column of a left join, a value required in an optional object): the result combines its optionality with the one of the
fragment (`mergeOptional`), as an operation of the library does with its operand, here and in the `IfValue` form; an
aggregate form gives the optionality it declares, as `count` of a column of a left join is required.
`FragmentFunctionBuilderIfValue` (`buildFragmentWithArgsIfValue`) returns the neutral condition of the `*IfValue`
operations when an optional argument in value mode has no value, with the optionality of the condition the function
builds. `FragmentFunctionBuilderMaybeOptional` (`buildFragmentWithMaybeOptionalArgs`) gives the result the optionality
its arguments give; its aggregate form merges it with the one the fragment declares, as `max` over no rows is null. The
aggregate forms mark the result `isAggregate`. The function of the user can return one of its arguments, so what the
builder changes on the result goes on a copy of its node, in a new value source of its class (`copyOfNode`,
`newValueSourceLike`).

## Rules

- **A value source doesn't change once created.** The constructor of its node writes its fields, and whoever creates
  it finishes it (the marks of a column, the columns of a copy of a table, the columns of a `with`); after that, what
  gives another optionality, another mark or another shape gives a new value source, and the original stays as it
  was: the hooks of a node create one (`projectingOptionalValuesAsNullable` of an aggregated array), and what must say
  something else of a value source it didn't create, like the result of the function of a fragment, which can be one
  of its arguments, changes a copy of its node in a new value source of the same class (`newValueSourceLike`). A
  node that is copied on a known path has its copy made by its constructor (`typedCopy` of a const, `copyWith` of an
  aggregated array, `asRequiredInOptionalObject` of a column), so the copy has the shape of a node just created; the
  result of the function of a fragment can be a node of any class, and only there `copyOfNode` copies its fields onto
  an object of its prototype. The fields a node never changes are `readonly`. Three exceptions: a virtual column made with
  a fragment (`ValueSourceFromBuilderNode`), whose builder runs the first time the column is written, not when it is
  created, so it can use the columns declared after it in the table, and keeps what it gives in `builderOutput`; the
  constant the SQL builder writes once and repeats (`reusedConstOf`, a node of its own), which keeps its SQL,
  written the first time, in an object it shares with its copies; and the name of a column escaped for each class of
  connection, which its node keeps (`escapedNames`).
- **The constructor of a node writes every field**, always in the same order (`this.isAggregate = false`), so each
  class of node has one shape; the lint rule `ts-sql-query/no-field-initializer` rejects a field with an initializer
  ([`CONVENTIONS.md` §2.3](../CONVENTIONS.md#2-internal-state)).
- **A node never imports a class of a data type, nor `ValueSourceRoot`.** It types a value source as a
  `NodeValueSource` and creates it with the class it receives. `ValueSourceRoot` and the classes of the data types
  import the nodes, never the other way round, and the files of this folder don't import each other in a cycle. The
  questions that recognise a value source of the user's hands (`nodeQuestions.ts`) import
  `ValueSourceRoot`, and no node imports them.
- **A value source is created only through the creation of its node**, called by the methods of the classes,
  `src/tables/columnsFrom.ts` or the code that gives the class of its data type; the SQL builder makes from a constant the one it writes once and
  repeats (`reusedConstOf`).
- **The code of a node runs on each query**: no closure, copy or temporary object per call, no cache of what is cheap
  (the rule of the hot path of `CLAUDE.md`).
- **Without a value, an operation reaches only what it writes**, and the neutral is written as an empty SQL: see
  "The operations that disappear without a value" in the README of the type system.

## Adding a kind of node

1. Its class (`extends ValueSourceNode`, or `ReceiverNode` when it wraps a receiver), with its fields written in its
   constructor, its `toSql` and what it changes, and its creation (`newValueSource(typeClass, new XNode(...))`), in the
   file of its group, or in a new file when it is a group of its own. A creation that a method of a class calls takes
   the value source it applies to as `AnyType | NodeValueSource`, so the method passes `this`.
2. If something outside the classes creates it, its creation returns `any`; if something else must recognise it, a
   question in `nodeQuestions.ts` (`isX(value)`, `value[impl] instanceof XNode`).
3. Its method in the SQL builder (`SqlBuilder.ts` and the file of its topic in the chain of `AbstractSqlBuilder`) if it writes an operation of its own.
4. Its tests in the matrix: the SQL it writes, and what it reaches (an optional join used only by it, a `with` inside
   it, an aggregate inside it).

## Casts that stay

The casts left in this folder are where the types and the run time differ on purpose:

- The casts between the public types and the run time live in a few functions: `asNodeValueSource`, `asDBColumnValueSource`, `newValueSource`, `newValueSourceLike`, `classOf` and `createAdaptedClass` (a class extending one TypeScript only knows as `DataTypeClass`). Besides them: a column node registers itself in a `Set<DBColumn>`, the neutral calls `trueWhenNoValue`/`falseWhenNoValue` that only its class (`BooleanConditionType`) has, an aggregated array is given to the SQL builder as its public type, and `dateOfCalendarValue` reads the receiver of the operation, generic over `T`.
