# The group by and the having

What the SQL builders write in the group by, the having and, over a derived table, the order by, where the plain form
isn't accepted or means something else. What each database resolves a name to in those clauses, with the evidence of
each engine, is in [`ALIASES.md`](./ALIASES.md); how a select is written, in [`README.md`](./README.md#how-a-select-is-written).

## A value alone in the group by or the order by

A term given as a value (not as a name of the select) goes through `appendValueTerm`, with the part it writes (the
value of a raw fragment that is only `${x}`). An integer alone there is the position of a column of the select
(`group by 1`, `order by 1`), and `true` too on MariaDB and on MySQL before 8.0 (measured on MariaDB 10.3 and 13.0
and MySQL 5.7; not on MySQL 8.0 nor 9): `expr + 0` is an expression of the same value, which no engine takes as a
position. So:

- **A literal of a boolean** (`true()`, `false()`) is written `true + 0` (`1 + 0` where the dialect writes a boolean as
  a number: SQLite, Oracle without its native boolean) where `booleanLiteralIsAPosition()` says so: MariaDB, MySQL
  before 8.0, SQLite, Oracle without its native boolean.
- **A parameter on MariaDB and MySQL**: mysql2 and mariadb write its value in the SQL, so the term asks its part for the
  data type of the parameter its SQL is alone (`dataTypeOfItsParameter()` of the protocol: a const of a value, also
  through a wrapper that writes it as it is), and a number, a bigint, a boolean, or an enumeration that may have a value
  that isn't a text, is written `? + 0`. The other databases bind the parameter, which is never a position.

Any other term is written as it is. The types reject a constant in those clauses, also a typed fragment of only
constants, so what reaches it is a raw fragment that is only `${const(1, 'int')}` or `${true()}` (the raw overload of
`orderBy`, which the types don't check); a typed fragment that is only `${x}` answers what its value answers, so a value
that came in past the types is written the same way. SQL Server rejects both, a constant expression (408) and a bare
parameter (1008), and PostgreSQL a constant that isn't an integer (`order by true`, 42601), with an error
([`test/LIMITATIONS.md`](../../test/LIMITATIONS.md)).

## A select in the group by

Oracle (ORA-22818) and SQL Server (error 144, "Cannot use an aggregate or a subquery in an expression used for the group
by list") reject a select in a term of the group by, whether it refers to the outer query (`subSelectUsing`) or not.
Their SQL builders write such a term once, in an outer apply after the joins of the from, and the query refers to its
column wherever it writes that same node:

```sql
select _apply_1_._value_ as "organizationId", count(*) as "issues"
from issue outer apply (select (select organization_id as "result" from project where id = issue.project_id) as _value_ from dual) _apply_1_
where priority >= :0 group by _apply_1_._value_ having _apply_1_._value_ > :1 order by "organizationId"
```

The outer apply gives one row for each row of the from, with the value of the term for that row: the same rows and
groups as the term written in place. Its parameters go in the outer apply, at its place in the text.

- **Only those two SQL builders decide it**, only for a plain select with a group by and a from: their
  `buildSelectWithColumnsInfo` looks at each term before the select is written (`groupByTermsInApplyOf`). A column, the
  usual term, isn't walked; any other term is walked with the search `aggregatesOrSelects`, found where it reaches a
  select, and a term with an aggregate of the query (`aggregatesOfThisQuery`), which the group by can't have, stays as
  it is. The
  other databases accept a select in the group by and write nothing of this.
- **The state is a frame of that select**, the record `GroupByTermsInApply`, made only when it has such a term and
  kept by the SQL builder (not by `SqlBuildContext`) while the select is written, with the frame of a select around it
  (`outer`). Each term gets a name of `newGeneratedName` (`_apply_N_`). The `appendSql` and `appendConditionSql` of the two
  builders write `_apply_N_._value_` for that node (`columnOfTheTermInApply`), a condition in its value form (compared with 1, or
  the boolean of Oracle 23ai with `booleanStorage: 'boolean'`); without a frame they read one field more. So the select list, the where, the having
  and the order by that give the term again, or name its column, refer to the outer apply; so does a select inside the
  query, but one that reads itself a table the term refers to: there the term is a value of the rows of that select,
  written as it is (`termsInApplySeenFrom`).
- **The from is written without the frame of its select**: the `buildFromJoins` of the two builders knows the from of
  that select by its list of tables (`query.tablesOrViews`, the same array), writes it and then the outer applies with
  the frame of the select around, so there, and inside the outer apply, the term is written as it is. A hook in the
  base that wrote the from of a select measured 3 % slower on `build.select-joins` (PostgreSQL), so the base
  has none.
- **The same node, not an equal one, is replaced**, also under a wrapper that writes its operand as it is
  (`asOptional()`, `asRequiredInOptionalObject()`). An equal value built again is written in place, and the database
  rejects the select as before.

## The having over a derived table

What each database resolves a name to in the group by, the having and the order by is in [ALIASES.md](./ALIASES.md):
read it before changing how a column of the select is written in those clauses.

A column of the select taken from `having(columns => …)` can be used inside a select of the having
(`exists(subSelectUsing(issue).from(project).where(project.id.equals(columns.name)))`). Written there as its SQL, it can
name a column of that select (`id + $1`, the SQL of a select of one table, names the `id` of `project`), and an
aggregate of the group that reads no column (`count(*)`, an aggregate of constants or an aggregate fragment without
one) is an aggregate of that select; Oracle reads in the select list of a select inside another one any aggregate of
the columns of the outer select as one of that select; as its alias, only MySQL, MariaDB and SQLite see it there, and
MySQL and MariaDB reject the alias of an aggregate. Each of those gives other rows, without an error. So a select whose
having refers to its columns (`havingColumnNames`) and reads one of them inside a select is written, on every database,
over a derived table with its groups, and its having is the where over it:

```sql
select _grouped_1_.status as status, _grouped_1_.total as total from (select status as status, count(*) as total from issue group by status) as _grouped_1_
where _grouped_1_.total = coalesce((select _grouped_1_.total + $1 as result from project where id = $2), $3) order by status
```

An aggregate of the select written by the user inside a select of the having, not through `columns`
(`having(count(issue.id).in(subSelectUsing(issue).from(project).where(…).selectOneColumn(count(issue.id))))`), is an
aggregate of the outer select for SQL, and PostgreSQL, SQL Server, SQLite and MySQL 8.0 and later read it so. Oracle
reads it in the select list of a select inside another one as an aggregate of that select, and MariaDB and MySQL before
8.0 (where it is the column of the select of an `in`, which they turn into a condition of that select) too: other rows,
without an error (raw SQL on Oracle 21 and 23, MariaDB 10.3 to 13.0, MySQL 5.7). On those
(`supportAggregateOfTheOuterSelectInASelect()` false) such a select is written over the derived table too, where that
aggregate is a column:

```sql
select _grouped_1_."status" as "status", _grouped_1_."issues" as "issues" from (select status as "status", count(id) as "issues" from issue group by status) _grouped_1_
where _grouped_1_."issues" in (select _grouped_1_."issues" as "result" from project where id < :0) order by "status"
```

- **The decision** (`needsHavingOverADerivedTable`, before the select list is written) is a walk of the having with
  `isAllowed(this, 'notAllowedInsideASelect')`: a select walks its inside with `'notAllowed'`, where a reference to a
  column of the select answers false. Any reference inside a select
  counts, also one to a column of a select inside it, which only writes the derived table where it wasn't needed; a
  disallowed value answers false too, and its error is given when the having is written. On the databases above, also
  `hasAnAggregateOfTheSelectInsideASelect`, a walk with `registerRequiredColumn` and
  `'aggregatesOfTheSelectInsideASelect'`, which registers in `aggregatesOfTheSelectFound()` only the aggregates inside a
  select that read some table, and only tables that select refers to outside it: it starts with no table and each
  select takes all of its `outerTablesOrViews` (`'aggregatesOfTheSelectInsideThisSelect'`), so a having without a
  select that refers to the outer query makes no set, and what it fills is kept by the SQL builder. On MariaDB and
  MySQL before 8.0 any such aggregate counts, also one that isn't the column of the select of an `in`, which only
  writes the derived table where it wasn't needed. A select read as an aggregated array is written so inside the
  select that wraps it (`_array_N_`), and SQL Server's select of the values of an array (`for json path`) converts its
  values over the derived table; the list of the aggregate of an array without that wrapper, the distinct values of an
  aggregated array, and a select with a column without a name are not written so.
- **The derived table** is the select with its columns, its from, its where and its group by (and `customWindow`), and
  the values it gives after them, each in `values` with its name over it in `valueNames`: each value source of the
  order by that isn't a column of the select (`_value_N_`, ordered over it by that name); each aggregate of the select in
  the having, registered by the walk of `registerRequiredColumn` with `'havingOverADerivedTable'` (outside
  the selects of the having any aggregate; inside one, an aggregate that reads some table, and only tables of the
  select, `registerAggregateOfTheSelect` of `nodes/ValueSourceNode.ts`): the column of the select or the value of its
  own of the same aggregate when there is one (`isTheSameAggregateAs` of the node: the same function of the same
  value), a `_value_N_` otherwise; and each column of the tables of the select that the having reads outside its aggregates
  (`_<table>__<column>_`, the same walk, which leaves the references and the aggregates out). The select over it writes
  its columns (converted there when it is the outermost query, `resultConversionWrapperAlias` for the order by of a
  converted column), `afterSelectKeyword`, the distinct and `beforeColumns`; the order by, the limit and `afterQuery`
  go around, as on any select.
- **Over the derived table** the reference to a column of the select is its column (`selectColumnOverTheDerivedTable`,
  also from a select inside the where whose own having is written over another derived table: `outer`), an aggregate
  the derived table gives is its column (`aggregateOverTheDerivedTable`, asked by the node of an aggregate function and
  of an aggregate fragment when it is written, by the node itself, so an aggregate written again elsewhere, like a
  `count(*)` of a select of the having, stays its own). Inside a select of the having (`writingInsideASelect`, set by
  `buildInlineSelect` while the derived table is in the context) only the aggregates the walk found there are
  (`aggregatesInsideASelect`): the same object, given in the having or in the order by, is there an aggregate of that
  select unless it reads some table and only tables of the outer one (a `count(*)` is one of that select). And a
  column of the tables of the select is written through `fakeNamesOf` (`_grouped_1_._issue__status_`), also inside a select of the having that refers to it (a select narrows
  `fakeNamesOf` to its `outerTablesOrViews`, so its own tables keep their names).
- **A column of the select with such an aggregate** (in the select list, not in the having): on the same databases
  (`supportAggregateOfTheOuterSelectInASelect()` false) each column of a plain select that isn't a column of a table
  is walked (`columnsWithAnAggregateOfTheSelectInsideASelect`): first `contains` with
  `aggregatesAlsoInsideSelects`, which stops at the first aggregate, also one inside a select, then, only there, the
  walk of the having. A select
  without a group by nor a having that has a column of its tables isn't walked: an aggregate of it inside a select would
  make the query invalid, not give other rows (measured: the walk of every column made `build.oracle-select-joins` 3 %
  slower). The ones with an aggregate of the select inside a select are
  written over the derived table, not in it (`columnsOverIt`): the other columns are columns of the derived table, and
  what it gives for those (their aggregates, the columns of the tables they read outside them) is decided before the
  select is written (`appendColumnsOfTheSelectOverItsDerivedTable`), because they come first in the text with their
  parameters; the derived table then writes it (`valuesToWrite`, `requiredColumns`). A having, if there is one, is the
  where over it. A value of the order by that isn't a column of the select is walked the same way (an entry that is a
  name or a column of a table isn't) and, with such an aggregate, is in `columnsOverIt` too: it is written over the
  derived table, in its order by.
- **What it doesn't give**: a select correlated with an outer query is written over a derived table that refers to the
  outer query, which MariaDB and MySQL before 8.0.14 don't accept (unknown column), in
  [`test/ENGINE_SUPPORT.md`](../../test/ENGINE_SUPPORT.md).
