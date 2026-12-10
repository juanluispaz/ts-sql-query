# The alias of a column of the select in the group by, the having and the order by

A column of the select has an alias (`select upper(status) as status`). Writing that alias in the group by, the having or
the order by would be the shortest SQL. But each database resolves a name without a table in each clause its own way:
some don't see the alias in some clauses (the select list is evaluated after them), others see it but give a column of
the tables with the same name the priority, and some change the rule inside an expression or an aggregate. When it goes
wrong the query gives no error: it gives **other rows**. So the library:

- never writes the alias in the group by;
- offers the form that refers to the column of the select and not to its SQL written again: `groupBy('alias')` and
  `having(columns => …)`, and lets each dialect decide how to write that reference;
- writes the alias in the order by only where every database resolves it the same way (a bare name), and inside an
  expression where the database resolves it to the alias (Oracle); elsewhere it writes the expression;
- writes a select whose having reads a column of the select inside a select over a derived table, where the column of
  the select is a column of the table the select of the having reads ([README.md, "The having over a derived
  table"](./README.md#the-having-over-a-derived-table)).

What each part of the SQL builders does with this is in [README.md](./README.md) ("A plain select", "The having over a
derived table", "The order by and its wrappers"). This page is the evidence behind those choices, and what the engines
do that the library doesn't use: read it before changing any of them.

## The history

| Commit | Decision |
|---|---|
| `8bbc5e61d` | `supportOrderByColumnAliasInExpression`: PostgreSQL and SQL Server reject `lower(<alias>)` in the order by. |
| `a716e3f18` | `groupBy('<alias>')` refers to the column of the select instead of writing again an expression that brings new parameters; first by its position, because a name of the group by is resolved against the columns of the from before the alias, and the query can't know every column. |
| `74f022ddb` | The SQL of the select is repeated where it is the same expression; the position only with parameters whose placeholder can't be repeated (MariaDB, MySQL): `appendGroupByPosition`. |
| `5cabf209f` | `having(columns => …)`: the column is written as the SQL of the select with the same parameters (PostgreSQL, SQL Server, Oracle, SQLite) or as its alias on MySQL and MariaDB. |
| `05692e223` | MySQL/MariaDB: in the having a name resolves first to a bare column of the group by with the same name; `having(columns => …)` filtered silently by that other column. Rejected with `HAVING_COLUMN_SHADOWED_BY_GROUP_BY_COLUMN`. |
| `745a0810b` | That error goes ("never throw to pre-empt an error of the database"): the shadowed column is written as its expression (`shadowedByGroupByColumn` in `buildSelectGroupBy` of `AbstractMySqlMariaDBSqlBuilder`). |
| `5702d9d6c` | Order by of a column of the select inside an expression (insensitive, the emulation of nulls): MySQL, MariaDB and SQLite took a column of the from with that name before the alias, silently. The SQL of the select is written; on MySQL, grouped by position, the order by goes over a select that wraps the query. |
| the having over a derived table | A column of the select inside a select of the having: written as its SQL it can name a column of that select, and an aggregate of the group can be read as one of that select (`count(*)` counts its rows); as its alias, most databases don't see it there. The select is written over a derived table, on every database. |
| `39887d571` | MySQL: a column of the select grouped by its position (parameters, or a select, which MySQL now groups by its position too) or a grouped expression that reads a column not grouped as it is, ordered inside an expression (insensitive, the emulation of nulls), is ordered over a select that wraps the query (taken again from `f011d0e40` and `676d5acbf`). |
| `1f9ad8d03`, `9917a3b98` | Oracle, MariaDB, MySQL 5.7: a column of the select list with an aggregate of the select inside a select is written over the derived table; the select of an aggregated array uses the derived table inside its wrapper. |

## The matrix, on real engines

Run with raw SQL, 2026-12-09, on MySQL 5.7.44, 8.0.46 and 26.10.0 (`ONLY_FULL_GROUP_BY` by default); MariaDB 10.3.39,
10.4.34, 10.5.29 and 13.0.2 (without `ONLY_FULL_GROUP_BY` by default; 13.0 and 10.3 also with it); PostgreSQL 17 and
18.6; SQL Server 2019, 2022 and 2025; Oracle XE 21 and Free 23; SQLite 3.54.0 (bun:sqlite). Every version of a database
gave the same unless said. Not run: PGlite, `node:sqlite`, sqlite-wasm, the older SQLite versions, other `sql_mode`s.

Tables `issue(id, status, title, priority, project_id)` and `project(id, status, name)`, with values where the alias and
the column give different rows (`abs(priority - 2)` groups {0, 1} where `priority` groups {1, 2, 3}).

**alias** / **column**: what the name resolved to; ✓ accepted (no conflict of names); ✗ an error; *silently*: the rows of
another query, without an error.

### Group by

| Probe | MySQL | MariaDB | PostgreSQL | SQL Server | Oracle 21 | Oracle 23 | SQLite |
|---|---|---|---|---|---|---|---|
| `group by s` (the alias) | ✓ | ✓ | ✓ | ✗ 207 | ✗ 00904 | ✓ | ✓ |
| `group by priority`, alias and column with the same name | column | column | column | column | column | column | column |
| The alias is a column of another table of the join | column (✗ 1055) | column, **silently**; with ONLY_FULL_GROUP_BY ✗ 1055 | column (✗) | column (✗ 8120) | column (✗ 00979) | column (✗ 00979) | column, **silently** |
| The alias inside an expression, `group by lower(s)` | ✓ | ✓ | ✗ | ✗ 207 | ✗ 00904 | ✗ 00904 | ✓ |
| `group by 1` | ✓ | ✓ | ✓ | ✗ 164 | ✗ 00979 | ✗ 03162 | ✓ |

In the group by a name is always the column when there is one with that name, in any table of the from; the alias is
seen only when there is none. The alias is never safe in the group by; the position doesn't exist on SQL Server nor
Oracle.

### Having

| Probe | MySQL | MariaDB | PostgreSQL | SQL Server | Oracle 21 | Oracle 23 | SQLite |
|---|---|---|---|---|---|---|---|
| `having s = …` (the alias of a grouped column) | ✓ | ✓ | ✗ | ✗ 207 | ✗ 00904 | ✓ | ✓ |
| The alias is a column of the table **not grouped** (`group by abs(priority-2) having priority = 0`) | alias | alias | column (✗) | column (✗ 8121) | column (✗) | column (✗) | column, **silently** |
| The alias is a column **grouped as it is** (`group by issue.priority having priority = 2`) | column | column | column | column | column | column | column |
| The alias is a column functionally dependent on the grouped primary key | alias | alias | – | – | – | – | – |
| The alias is a grouped column, and the expression of the alias is grouped too | depends on the expression: `upper(title) as priority … group by upper(title), priority` the column, **silently**; `upper(status) as status … group by upper(status), status` the alias (5.7, 26.10) | ✗ 1052 ambiguous | – | – | – | – | – |
| The grouped expression written again (`group by upper(status) having upper(status) = …`), with or without the table | ✗ 1054 | ✗ 1054 | ✓ | ✓ | ✓ | ✓ | ✓ |
| The grouped expression inside another one (`lower(upper(status))`) | ✗ 1054 | ✗ 1054 | ✓ | ✓ | ✓ | ✓ | ✓ |
| A column grouped as it is inside an expression (`group by status having upper(status) = …`) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| The alias of the grouped expression | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| The alias inside an expression (`concat(s, 'x')`) | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| The alias is a column not grouped, inside an expression (`priority + 0`) | alias | alias | column (✗) | column (✗) | column (✗) | column (✗) | column, **silently** |
| The alias of an aggregate (`c > 1`, `c + 0 > 1`) | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| The alias of an aggregate inside another aggregate (`max(c)`) | 8.0, 26.10: ✗ 1111; 5.7: accepted, no rows | accepted, no rows | ✗ | ✗ | ✗ | ✗ 00935 | ✗ |
| The alias is a column, inside an aggregate (`priority * 10 as priority … having sum(priority) > 3`) | column | column | column | column | column | column | column |
| The alias without a conflict inside an aggregate (`max(s)`) | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ | ✓ |
| The alias is a column (not grouped) of another table of the join | alias | alias | column (✗) | column (✗) | column (✗) | column (✗) | column, **silently** |

- **MySQL and MariaDB**: in the having a name resolves to a column **grouped as it is** (compared without the case)
  before the alias, and to the alias before a column not grouped (even a functionally dependent one). Inside an
  aggregate, to the column before the alias. And **a column of the tables that isn't grouped as it is doesn't exist in
  the having**, even when the expression that uses it is grouped: `upper(status)` with `group by upper(status)` is
  "Unknown column" on every version, with or without `ONLY_FULL_GROUP_BY`. The only way to name a grouped expression is
  its alias.
- **PostgreSQL, SQL Server and Oracle 21** don't see the alias in the having; a grouped expression written again works.
- **Oracle 23** sees the alias in the group by and the having, with the column first in a conflict. The library doesn't
  use it.
- **SQLite** sees the alias, but a column (even not grouped) goes first: an alias named as a column of the tables filters
  silently by that column.

### A select inside the having

| Probe | MySQL | MariaDB | PostgreSQL | SQL Server | Oracle 21/23 | SQLite |
|---|---|---|---|---|---|---|
| The alias inside the select (`exists(select … where project.status = s)`) | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| The alias named as a column of the table of the select inside | column inside | column inside | column inside | column inside | column inside | column inside |
| The alias of an aggregate inside the select | ✗ 1247 | ✗ 1247 | ✗ | ✗ | ✗ | ✓ |
| The grouped expression written again with its table (`upper(issue.status)`) | 26.10: ✗ 1055; 5.7, 8.0: ✗ 1054 | ✗ 1054 | ✗ "subquery uses ungrouped column" | ✓ | ✓ | ✓ |

Inside a select a name is first a column of its own tables: a column of the select written there by its alias, or by
its SQL without its table, can name a column of that select.

### Order by

| Probe | MySQL | MariaDB | PostgreSQL | SQL Server | Oracle 21/23 | SQLite |
|---|---|---|---|---|---|---|
| `order by s` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Alias and column with the same name, a bare name | alias | alias | alias | alias | alias | alias |
| The alias is a column of another table of the join, a bare name | alias | alias | alias | alias | alias | alias |
| The alias is a column, grouped by the expression | alias | alias | alias | alias | alias | alias |
| The alias inside an expression (`lower(s)`) | ✓ | ✓ | ✗ | ✗ 207 | ✓ | ✓ |
| The alias is a column, inside an expression (`priority + 0`) | column | column | column | column | **alias** | column |
| The alias is a column of another table, inside an expression | column | column | column | column | **alias** | column |
| The alias is a column, inside an aggregate (`sum(priority)`) | column | column | column | column | **alias** | column |
| The alias is a column inside an expression, grouped by the expression | ✗ 1055 | column, silently | ✗ | ✗ 8127 | alias | column, silently |
| `order by 2` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| The alias of an aggregate | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| The alias of an aggregate inside an expression (`c + 0`) | 8.0, 26.10 ✓; 5.7 ✗ 1247 | ✗ 1247 | ✗ | ✗ | ✓ | ✓ |
| An expression over the grouped expression (`group by upper(status) order by lower(upper(status))`, `upper(note) is null`, `collate`) | **✗ 1055** (5.7, 8.0, 26.10) | ✓ | – | ✓ (2019, 2025) | – | – |
| The same written over the alias (`order by lower(s)`, `s is null`) | ✓ | ✓ | – | – | – | – |

A **bare** alias in the order by is safe on every database. Inside an expression or an aggregate, Oracle resolves it to
the alias and every other database to the column; PostgreSQL and SQL Server don't even see it. MySQL, with
`ONLY_FULL_GROUP_BY`, doesn't recognise an expression that wraps a grouped expression (in the order by nor in the select
list); it does over a column grouped as it is (`order by lower(status)` with `group by status`).

## What the library writes

| Case | MySQL / MariaDB | PostgreSQL / SQLite / SQL Server | Oracle |
|---|---|---|---|
| `groupBy('status')` of `status: upper(status)` | `group by upper(status) order by status` | the same | the same, the alias quoted |
| With a parameter, `level: priority + 1` | `group by 1 having level < ? order by level desc` | `group by priority + $1 having (priority + $1) < $2 order by level desc nulls last` | the same with `:0` |
| `having(columns => columns.status…)` | `having status = ?` (alias) | `having upper(status) = $1` (the SQL of the select) | the same |
| `having(columns => columns.total > 1)` | `having total > ?` | `having count(*) > $1` | the same |
| The alias shadowed by a grouped column (`priority: title`, `groupBy('priority', 'p')` with `p: priority`) | `having issue.title = ?` (the expression) | `having title = $1` | the same |
| The column of the select inside a select of the having | `select _grouped_1_.status as status, _grouped_1_.total as total from (select … group by status) as _grouped_1_ where _grouped_1_.total = (select _grouped_1_.total … from project …)` | the same | the same |

Which of these are delicate:

1. **The alias in the having of MySQL/MariaDB.** It is right only because the library writes the columns of the tables
   in the having with their table (`appendHavingCondition` unsets the safe table) and detects the case where the alias
   loses: a column of the group by written as it is with the same name, without the case (`shadowedByGroupByColumn`).
   A functionally dependent column doesn't shadow it, so looking only at the bare terms of the group by is right.
2. **The expression in the having of MySQL/MariaDB.** Where the library writes the value instead of the alias (shadowed),
   that value works only if each column it reads is grouped as it is or inside an aggregate.
3. **The order by inside an expression.** The alias is safe only bare. The library writes the expression on MySQL,
   MariaDB, SQLite, PostgreSQL and SQL Server, and the alias on Oracle (there the alias wins inside expressions and
   aggregates too, and is quoted in lower case, other than the column in upper case). On MySQL that expression, when the
   column is a grouped expression that reads a column not grouped as it is, is rejected (1055): there the order by goes
   over a select that wraps the query (`needsSelectOrderByWrap` of `MySqlSqlBuilder`), where the alias is the only
   column with that name.
4. **The group by.** Never the alias: the SQL again, or the position on MySQL and MariaDB, where it is also the only way
   not to repeat a parameter; and on MySQL the position of a column of the select with a select, which written again
   isn't the same for it (1055).
5. **Oracle in the order by with aggregates**: `sum(priority)` of the order by reads the alias `priority` if there is
   one. The library writes the order by without a safe table (each column with its table), so it isn't affected; a raw
   fragment of the user in the order by could be.

## What has no plain SQL

1. **MySQL/MariaDB: a grouped expression that isn't in the select, in the having.** No plain SQL names it (unknown
   column): the columns it reads don't exist there, and it has no alias. Moving the condition to the where is not the
   same query: it gives the same groups only when the condition gives the same answer for every row of a group, which a
   collation that groups values the condition tells apart breaks (MariaDB 13.0: `having length(u) = 1` keeps a group of
   3 rows, the where keeps 1 of them).
2. **MySQL/MariaDB: the shadowed alias whose value can't be written in the having** (`priority: upper(title)` with
   `p: priority` in the group by): the alias loses (MySQL silently, MariaDB ambiguous, 1052) and the expression doesn't
   exist there. The library can't rename the alias, which is the key of the result.
3. **SQLite resolves in the having the column before the alias, without an error.** Writing an alias in the having of
   SQLite is never safe: the library doesn't (it copies the SQL).
4. **The group by can't use the alias on any database** without the risk that a column of any table of the from with
   that name wins (on MariaDB without `ONLY_FULL_GROUP_BY` and on SQLite, silently). The library knows only the
   columns declared, not every column of the tables, so it can't check there is no conflict.
5. **The alias inside an expression of the order by** resolves to the column on every database but Oracle, and
   PostgreSQL and SQL Server don't see it. The expression, the alternative, clashes on MySQL with a grouped expression.
   With parameters and on MySQL only the wrapping select serves, and it can't see an expression that isn't a column of
   the select ([`test/LIMITATIONS.md`](../../test/LIMITATIONS.md)).
6. **Inside a select of the having** the alias is seen only on MySQL, MariaDB and SQLite, and a column of the tables of
   that select always wins; the expression with its table is rejected by PostgreSQL and by MySQL/MariaDB when its columns
   aren't grouped as they are, and an aggregate without columns (`count(*)`) is one of that select. The library writes
   the select over a derived table, which MariaDB and MySQL before 8.0.14 don't accept inside a correlated select
   ([`test/LIMITATIONS.md`](../../test/LIMITATIONS.md)). An aggregate of the select written there by the user is one of
   that select on Oracle (in its select list) and on MariaDB and MySQL 5.7 (the column of the select of an `in`): the
   library writes the select over the derived table there too, where the aggregate is a column, and so a column of the
   select list with such a select inside.
7. **Behaviours of the engines without sense**, better not provoked: `having max(c)`, with `c` the alias of an aggregate,
   is accepted by MySQL 5.7 and MariaDB and gives no rows; MariaDB 10.3–13.0 and MySQL 5.7 reject the alias of an
   aggregate inside an expression of the order by (1247), and 8.0+ accept it.

## Safe rules for whoever touches this

1. **Group by**: never the alias. Write the SQL of the column of the select; its position only where a parameter can't
   be repeated (MySQL, MariaDB) and the database accepts it (not SQL Server nor Oracle).
2. **Having on PostgreSQL, SQL Server, Oracle and SQLite**: the SQL of the column of the select, with the same
   parameters. Never the alias (it doesn't exist on three; on SQLite it loses to a column without a warning).
3. **Having on MySQL and MariaDB**: the alias, unless a column of the group by written as it is has the same name
   (without the case); then the value, which works only if the columns it reads are grouped as they are or inside an
   aggregate. Inside an aggregate the alias is a column (see the table above), so there a column of the select is
   written as its value (`max(issue.title)`, `sum((issue.priority + ?) * issue.number)`), which an aggregate can read.
   A column of a table in the having is always written with its table.
4. **A select inside the having** that reads a column of the select: the derived table, on every database; one that
   reads an aggregate of the select: the derived table on Oracle, MariaDB and MySQL before 8.0 (there also a select of
   the select list or of the order by).
5. **Order by**: the bare alias is safe everywhere. Inside an expression or an aggregate: the alias on Oracle, and on
   the others the expression of the select; on MySQL, if that column is a grouped expression, that fails and the
   wrapping select is needed.
6. **A column of the tables in the order by goes with its table**: Oracle reads an alias inside an aggregate of the
   order by.
7. **Before changing any of these rules**, run the probes on the oldest and the newest version of each database, with
   data where the alias and the column give different rows, and on MariaDB with and without `ONLY_FULL_GROUP_BY`:
   several of these failures only give other rows.
