# Single operations that need a rule

The cases of one operation, or of one kind of operand, that the SQL builders write in a way of their own, with the
reason of each one: read the one you touch. How the rest is written is in [`README.md`](./README.md).

| Section | Touches |
|---|---|
| [An empty text as an operand](#an-empty-text-as-an-operand) | a comparison, a concatenation or a list with an empty text |
| [`replaceAll` with an empty text to look for](#replaceall-with-an-empty-text-to-look-for) | `replaceAll`, every database |
| [SQLite: a replace without the functions of the library](#sqlite-a-replace-without-the-functions-of-the-library) | `replaceAllInsensitive` and an empty text to look for, on SQLite |
| [The text of a uuid in a comparison](#the-text-of-a-uuid-in-a-comparison) | `asString()` of a uuid |
| [Oracle: `concat` and null](#oracle-concat-and-null) | `concat` on Oracle |
| [Oracle: `replaceAll` and null](#oracle-replaceall-and-null) | `replaceAll` on Oracle |
| [The parentheses of an operand](#the-parentheses-of-an-operand) | any operation whose SQL is an operand of another |
| [The parentheses of a value of a fragment](#the-parentheses-of-a-value-of-a-fragment) | `fragment` and `rawFragment` |

## An empty text as an operand

An empty text known when the query is built (`''`, or a constant whose value is `''`:
`isEmptyTextKnownWhenTheQueryIsBuilt`) as an operand of a text operation is written as what it means, whatever
`allowEmptyString` says: without it the connection sends an empty text as null, and the operation would give null
where JavaScript gives a text. It costs one comparison per operand of these operations only.

- **`concat`, `concatIgnoringNull`**: the literal `''` takes the place of the operand (`t || ''`, `concat(t, '')`,
  `t + ''`), not dropped, so the conversion of the other operand stays (the text of a uuid on SQL Server). Oracle
  drops it instead: `''` is null there, and `concat_strict(t, '')` or the null check of the `case` would make it null.
  `concat` of `OracleSqlBuilder` writes the other operand alone; in a chain, `concatChainDropsValue` drops a value
  `''` and `concatChainSql` skips a receiver `''`. Its `concatIgnoringNull` writes `''` with the native `||`.
- **The affix predicates** (`contains`, `startsWith`, `endsWith`, their `not` and `Insensitive` forms):
  `likeAnyText` writes `<receiver> like '%'` (`not like '%'`), true for every text and null for a null one, with no
  escape, `lower`, `ilike` nor `collate`. The base predicates check it first; the insensitive ones then call
  `…InsensitiveText`, the hook a dialect overrides (MariaDB and MySQL, SQL Server). So the null emulation of Oracle's
  affix patterns never sees an empty text.
- **`replaceAll`, `replaceAllInsensitive`**: an empty replacement is the literal `''` (`appendReplaceOperand`,
  `escapeRegexpReplacement`, whose dialect part is `escapeRegexpReplacementText`). An empty text to look for: below.

A comparison with null is not a text operation: there an empty text known when the query is built is what the
connection sends, null without `allowEmptyString` (`isNullWhenSent`), and on Oracle always, where an empty text is
null; the conversion of its position decides it (`emptyTextSent`): a type adapter that sends an empty text as another
value makes it that value. It decides `isNull` and `isNotNull` of a constant, settled while the query is built, and the null check of the
`is` and `isNot` of SQL Server, so they give the rows of `is not distinct from` on the other databases. The conversion
runs while the SQL is built: a type adapter that throws for an empty text throws when the SQL of
`const('').isNull()` is built, and the query isn't sent.

## `replaceAll` with an empty text to look for

`replaceAll` and `replaceAllInsensitive` give what `String.prototype.replaceAll` gives: with an empty text to look for
(`'aBcb'.replaceAll('', 'X')` is `'XaXBXcXbX'`), the replacement at every position, also at the start and at the end.
The `replace` of every database gives the text as it is, so the base (`replaceAllOrEmptyFind`) writes another way.
The dialect writes the replace itself in `replaceText` and `replaceTextInsensitive`.

- An empty text known when the query is built writes only `replaceAllEmptyFind`, whatever `allowEmptyString` says;
  where the database has no way (`supportReplaceAllEmptyFind` false) it is rejected (`UNSUPPORTED_QUERY`): its
  `replace` gives the text as it is.
- A text to look for computed by the query (a column, an expression; not a constant, whose value is known), on a
  connection with `allowEmptyString`, writes `case when <emptyTextCondition> then <replaceAllEmptyFind> else
  <replace> end`. A text that isn't empty, a constant too, writes the replace alone.
- `replaceAllEmptyFind` per database: PostgreSQL `regexp_replace(t, '', r, 'g')`; MariaDB and MySQL
  `concat(r, regexp_replace(t, '(?s)(.)', concat('<group 1>', r)))`, because MySQL rejects an empty pattern and MariaDB
  skips empty matches (and `(?:)` on MySQL gives `''` for an empty text, where JavaScript gives `r`); Oracle
  `regexp_replace(t, '()', r)`; SQL Server 2025 `regexp_replace(t, '(?:)', r)` (an empty pattern gives the text);
  SQLite `tsq_ci_replace(t, '', r)` with the functions of the library, a recursive query without them (below). The replacement goes through
  `escapeRegexpReplacement`, so it stays literal.
- `emptyTextCondition` doesn't compare with `''`: on MariaDB, MySQL (a `PAD SPACE` collation) and SQL Server `' ' = ''`
  is true. It is `char_length(x) = 0` on MariaDB and MySQL, `datalength(x) = 0` on SQL Server, `x = ''` on PostgreSQL
  and `length(x) = 0` on SQLite. Oracle has none: an empty text is null there, so a value of the query can't be told
  from null and writes the replace.
- Where the insensitive replace already gives the result for a text of the query
  (`replaceTextInsensitivePutsEmptyFind`: PostgreSQL's `regexp_replace(..., 'gi')`, SQLite's `tsq_ci_replace`), it is
  written as it is.
- `supportReplaceAllEmptyFind` is false where there is no way: MySQL before 8.0 and SQL Server before 2025, without
  `regexp_replace`. A text to look for of the query that is empty writes the `replace` there (its value isn't known).
- MySQL gives a parameter without a value the character set binary, and the `replace` that escapes a text of the query
  for `regexp_replace` then gives a binary text, which `regexp_replace` rejects (`Character set … cannot be used in
  conjunction with 'binary'`). `appendRegexpTextToEscape` writes such a parameter in `concat('', ?)`, which takes the
  character set of the text and keeps the collation of the other operands; a `cast(? as char)` takes the collation of
  the connection, and a column with another one fails (`Illegal mix of collations`).

## SQLite: a replace without the functions of the library

SQLite's `replace` distinguishes the case and leaves a text as it is for an empty text to look for. Without
`tsq_ci_replace`, `replaceAllInsensitive` and the empty text to look for are a recursive query in parenthesis, which
replaces one match (or puts the replacement before one character) in each step:

```sql
(with recursive _replaced_1_(_text_, _find_, _replacement_, _result_) as (select <text>, <find>, <replacement>, '' union all
  select substr(_text_, instr(lower(_text_), lower(_find_)) + length(_find_)), _find_, _replacement_,
    _result_ || substr(_text_, 1, instr(lower(_text_), lower(_find_)) - 1) || _replacement_
  from _replaced_1_ where instr(lower(_text_), lower(_find_)) > 0)
 select _result_ || _text_ from _replaced_1_ where instr(lower(_text_), lower(_find_)) = 0)
```

- **The operands are all in the first select, which has no from**, each one once: a column written without its table
  can't be taken by a column of the recursive query, and it is valid wherever a value is (an aggregate of the outer
  select, a group by, a set, a returning, the select of another recursive query), one inside another too.
- A text to look for of the query that can be empty stops at once (`f <> ''`), so it gives the text as it is; with
  `allowEmptyString` the `case when` above never writes it for an empty one. A replacement of the query that can be
  null adds `|| substr(r, 1, 0)` to the result, null without any match too, as `replace`.
- It folds what `lower` folds (ASCII), as the other insensitive operations do there.

## The text of a uuid in a comparison

The text of a uuid (`asString()`, `UuidTextType`) writes no conversion: its SQL is the uuid. Where the database keeps
that type (`uuidTextKeepsTheUuidType()`: SQL Server's `uniqueidentifier`, MariaDB 10.7+ with `uuidStrategy` `'uuid'`)
a comparison with a text converts that text to a uuid: SQL Server fails for a text that isn't a uuid (`Conversion
failed when converting from a character string to uniqueidentifier`), MariaDB makes it NULL and gives the wrong rows
without an error (`notEquals('abc')` finds none). And SQL Server orders a `uniqueidentifier` by its last bytes first,
not as its text.

So `uuidTextComparedAsText` decides, at the start of `equals`, `notEquals`, `inList`, `notInList`, `lessThan`,
`greaterThan`, `lessOrEqual`, `greaterOrEqual`, `between`, `notBetween`, the `is` and `isNot` of MariaDB (SQL
Server's call `equals`), and the branches of `equalsInsensitive` and `notEqualsInsensitive` that compare without
`lower` (with a collation, only the receiver: on MariaDB the `collate` after the other operand makes a text of it, a
native UUID too; SQL Server's override converts both, as it is, the case doesn't matter there), whether the text of the uuid is written as a text (`appendUuidTextAsText`: `lower(convert(nvarchar(36), u))`,
`cast(u as char(36))`), through the operand `UuidTextAsTextOperand` (a `SqlPart`):

- An order (`<`, `between`, ...) always: the order of the texts is the one of every database.
- An equality only when the other operand may not be a uuid (`isUuidOperand`): a text written in the query in the
  form of a uuid (`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`, in any case; another form the database accepts as a uuid,
  with braces or without hyphens, isn't the text of the uuid), a null, a uuid or the text of another uuid, a list
  of them, or a select of one column that is one of them in every arm, compares the uuids: the same rows (the equality of two uuids ignores the case, as the collation of the
  database does by default), and the column is read by its index.
- The text of a uuid on the other side of a text that isn't one (`title.equals(u.asString())`) is converted too.

`like` and the affix predicates are left as they are: they accept the uuid and compare its text.

On MariaDB with a native uuid, `valueWhenNull`, `nullIfValue`, `min` and `max` write each text of a uuid as a char
(`cast(u as char(36))`): their result is a text, and a UUID neither orders as its text (MariaDB orders a uuid v1 by its
time) nor compares with another text. The text of a constant uuid is its parameter, already a text: it is written as
it is, there and as a value of a fragment (`appendFragmentParam`, `appendRawFragmentParam`), the other place where the
text of a uuid is written as a char.

The `order by` of the text of a uuid writes it as a text (`appendUuidTextAsText`) where the database would order the
uuid (`isUuidTextOrderByEntry`: an `asString()` named by its column, written as an expression, or a column of a
compound that is one in every arm; not a column already converted by `uuidTextsAsText`). `appendOrderByColumnAlias`
and `appendOrderByColumnExpression` convert it once, guarded by `orderByEntryWrittenAs` (`'uuidTextAsText'`); the null
check of the `nulls first/last` emulation and the insensitive `lower(...)` / `collate` set that guard too, because they
don't need the text or already give it. On SQL Server a compound select is ordered over a wrapper
(`needsCompoundUuidTextOrderByWrap`), and so is a distinct select (see the order by and its wrappers). In a distinct
select that orders only by what it selects, an `asString()` expression that isn't ordered over a wrapper is left as it
is, because only then is it the expression of the select.

## Oracle: `concat` and null

Oracle's `||` reads a null as an empty text: `'x' || null` is `'x'`, where every other database gives null. That shows
twice: a `concat` that gives a text where its type says it can be null, and an affix predicate (`startsWith`,
`contains`, ...) over a null term that becomes `like '%'` and finds every row instead of none. `concat` and the affix
patterns are one seam on purpose: a `startsWith` that gives null while `concat` doesn't would only move the
difference. Each call picks one of three ways (per call, because the connection gives the builder its configuration
after its constructor):

- with `libraryFunctions`, the function of the library that gives null for a null operand
  (`oracleConcatFunction`, written by `concatSql`; the affix patterns nest it): it writes each operand once, and
  needs no parenthesis around it (`needsParenthesis`);
- with `ignoreNullInConcat`, the native `||`, Oracle's own meaning;
- otherwise, null is given as on the other databases: `case when <a> is null or <b> is null … then null else a || b
  || … end`, one flat `case` over the whole chain. `appendConcatNullCheck` writes the check over the operands that
  can be null when the query runs, with their params, before the ones of the value; `concatChainSql` writes the
  value with no null handling. Both walk the operands of the chain directly, descending into a `concat` operand: an
  operand that is any other operation (a concat inside `valueWhenNull`) is one leaf, with its own `case`. Without an
  operand that can be null the check is empty, no param has been pushed, and the bare `||` is written; a chain that
  already holds a null (`concatChainIsNull`) is null. The affix patterns wrap their pattern the same way
  (`poisonAffixPattern`), with the term written twice.

The `case` writes each operand that can be null twice, with its own params each time (the library never reuses a
placeholder): free for a column; the function of the library is there for an expensive operand. A `.concatIfValue()`
is a link of the chain even without a value, when only its operand goes (`concatChainDropsValue`): as a leaf, a
receiver that is a concat would come back with its own `case`, which this level then writes twice, once per branch.
`concatIgnoringNull` is the native `||` whatever the configuration: it never gives null for a null operand.

## Oracle: `replaceAll` and null

Oracle's `replace` gives the text for a null text to look for and deletes each match for a null replacement (a null
text is an empty one there). `replaceAllOrEmptyFind` of `OracleSqlBuilder` gives null as the other databases do,
unless `ignoreNullInConcat`: a null known when the query is built writes `null`; otherwise the text to look for and
the replacement that can be null when the query runs (`canBeNullWhenTheQueryRuns`: not a constant, not `''`) are
checked first, `case when <f> is null [or <r> is null] then null else <replace> end`, their params before the ones of
the replace. The receiver needs no check (`replace` of a null text is null). It isn't a function of the library, even
with `libraryFunctions`: a PL/SQL function would lose the collation forced on its operands.

## The parentheses of an operand

An operation writes each operand with `appendSqlParenthesis` (or `appendValueParenthesis`), which wraps it when its node
writes an operation of `parenthesisedOperations` (`needsParenthesis`). The list has every operation whose SQL isn't
delimited: the arithmetic, the comparisons and the predicates (`is null`, `in`, `like` and the affixes, `between`,
`not`, `not exists`: on SQLite, MySQL and MariaDB they bind at the level of `=` or looser, so `flag = priority is null`
would be `(flag = priority) is null`), `and`, `or`, `concat`, `collate`, a fragment, and each form of a dialect that
ends in an operator (`sign(x) * power(...)` of `cbrt`, `dayofweek(x) - 1`). A node that writes the SQL of another
(`asOptional`, `allowWhen`, `trueWhenNoValue`, `valueWhenNoValue`, a virtual column, a fragment that is only `${x}`)
gives the operation of that one (`operationName`), so it is wrapped as that one would be. Three more cases:

- A boolean column stored with other values (`CustomBooleanTypeAdapter`), and on Oracle without its boolean and on SQL
  Server any boolean column, is written as a condition as its comparison, `done = 'Y'`, `invoiced = 1`, without
  parentheses (`columnWritesAComparisonAsCondition`), so a `where`, an `on`, a `case when` and an `and` or `or` write
  it as it is: where its condition is an operand (`negate`, `appendConditionSqlParenthesis`, a value of a fragment) it is wrapped
  (`conditionNeedsParenthesis`, from `writesAComparisonAsCondition` of the part), and so is a fragment of only that
  column used as a value (`writesAComparison`).
- A condition written as a value with a `case` (Oracle without its boolean, SQL Server) delimits itself and isn't
  wrapped again (`writesAConditionAsACase`).
  A fragment writes each boolean as a condition, and only `booleanAsValue` of the connection, which the user calls,
  asks for the value: the library doesn't read the text around it to choose (decided by the maintainer).
- The operand of `not` is wrapped whenever it is an operation of the list, also a comparison or a predicate that binds
  tighter than `not` on every database: `not (a = b)`, as version 1 wrote it. It is a decision, not a need of the
  precedence: it reads well, and it keeps the meaning on MySQL and MariaDB with `sql_mode=HIGH_NOT_PRECEDENCE`, where
  `not a = b` is `(not a) = b`.

The library never reads the SQL already written to decide (its own or a fragment's): where the node knows, it says;
where nothing knows, the safe form is written. On PostgreSQL an instant, the one of a zoned date and time and, on a
database outside UTC, the one of a date and time without zone or of an instant is followed by `::timestamptz` (its type)
or by `at time zone`, which bind tighter than any operator (`instantToZoned`, the operand of a zoned operation, the text
of a zoned value, `postgreSqlZonedValueSql` for the argument of the parts of a date). The operand is wrapped as for any
operator, by its node (`operandNeedsParenthesis`): a column, a parameter, a call or a `case` isn't; an operation of the
list is, and so is a fragment, whatever its text; a name read from another select (a derived table, the select a
wrapper reads) is wrapped as the value it reads, an extra pair that changes nothing. `instantToZoned` writes a parameter
without the type its position would force and casts it itself (`$1::timestamptz` with every query runner). The
projection of the connection with a database outside UTC (`PostgreSqlConnection.transformProjection`) receives the SQL,
and what the node says of it in the context of the type adapters (`setProjectedSqlForm`, given by the SQL builder
of PostgreSQL only with a database outside UTC, `pgProjectedSqlForm`): a parameter of a date and time is already a
timestamptz and stays as it is (`$1::timestamptz`), any other value is cast and wrapped as an operand by its node
(`ts::timestamptz`, `(ts + …)::timestamptz`); a projection without it writes the
safe form, `(<sql>)::timestamptz`. The wall clock that the offset `'prefer'` uses three times is computed once in a subquery unless it is a
column (`isComputedZonedOperand`), on PostgreSQL; on Oracle it is always a cast (`zonedWallClockOfPlain`), computed once.

## The parentheses of a value of a fragment

The text of a fragment (`fragment.sql`, `rawFragment`) is the user's, and the library doesn't read it: a value written
there as an operation (`priority + 10`, a comparison, a predicate, an `or`, another fragment; for a fragment, also a
column written as its comparison) is wrapped in parentheses (`fragmentValueNeedsParenthesis` of
`AbstractExpressionsSqlBuilder`), so `${level} * 2` is `(priority + $1) * 2` and not `priority + $1 * 2`, another value
without an error. It is wrapped wherever it is in the text, also where it stands alone, as an argument of a function or
an element of a list: `coalesce(${level}, 0)` is `coalesce((priority + $1), 0)`, and `(${level}) * 2`, where the user
already wrote the parentheses, is `((priority + $1)) * 2`. The library doesn't read the text around the value: knowing
whether a `(` or a `,` there delimits an operand would mean parsing the user's SQL (a comment, a quoted text), and an
extra pair of parentheses never changes the meaning. A whole fragment that is an operand of another operation is
wrapped by that operation (`fragment` is in `parenthesisedOperations`). A fragment inside another one, or a virtual
column made with one, is wrapped too, even when its text is a single call (`(length(title)) + (length(title))`,
`(calculateAge(birthday)) is not null`); a fragment that is only one value (`${x}`, the shape of its template, not its
text) writes that value, and is wrapped as it is. `fragment` and `rawFragment` share `appendFragmentSql`: a fragment
writes its values as conditions, a raw fragment as values (a condition written as a value with a `case` delimits
itself, `writesAConditionAsACase`).
