# No text ends early

Every value goes as a parameter; the text written in the SQL can't close what holds it.

## Identifiers

`forceAsIdentifier` doubles the closing quote of the database inside the name (`"` on
PostgreSQL, Oracle and SQLite, `` ` `` on MariaDB and MySQL, `]` on SQL Server: `identifierOpenQuote` /
`identifierCloseQuote`). A name counts as already quoted (`isQuotedIdentifier`, written as it is) only when it
is a sequence of parts separated by dots, each quoted well (the closing quote doubled inside) or without quotes,
with at least one quoted (`"s"."T"`, `[s].[t]`, `dbo.[Order]`): only starting and ending with the quote isn't
enough, and nothing is stuck to a quoted part (`` `a`# `` is quoted). The characters of a part without quotes are
those its database accepts there, `unquotedNameRunPattern`: letters, marks, digits, `_`, `$` and the dots between the
parts on MariaDB and MySQL; the same on PostgreSQL and SQLite, but a part doesn't start with `$` (a parameter, or
on PostgreSQL a text quoted with dollars); also `#` and `@` on Oracle (`V$SESSION`, `T#1`, `t@link`) and SQL Server
(`#temp`, `##global`, `@table`). `#` starts a comment on MariaDB and MySQL, `#` and `@` are operators on
PostgreSQL, and `#x`, `@x`, `$x` are parameters on SQLite. A name that isn't strict (a table, a view, a `with`, a
sequence, a function or a procedure) is written as it is when it is a sequence of those runs and parts quoted with
any quotes the database reads as the quotes of a name, stuck together or not (`endOfQuotedNamePartOfDialect` with
`alternativeQuotes`: Oracle's `"S"."T"@remote`; SQL Server's `"` with `QUOTED_IDENTIFIER` on; SQLite's `` ` `` and
`[...]`, which ends at its first `]`; MariaDB and MySQL's `"` with `ANSI_QUOTES`, only without a backslash, which
escapes inside a text without that mode; PostgreSQL's `U&"..."`, with its `UESCAPE` when it isn't a backslash).
Anything else is quoted, without an error: the database says whether that name exists. So a name that the
database read well keeps its SQL, and one that would have broken it is now one name.

## Literals

`appendLiteralValue` (the values of a `CustomBooleanTypeAdapter`) and the keys of the objects of
`aggregateAsArray` go through `appendUnsafeLiteralValue`, which doubles `'` and, where it escapes
(`literalBackslash`, MariaDB and MySQL), `\`. SQL Server below 2025 writes the JSON as text: the key goes in as
`JSON.stringify` writes it, inside that literal.

## Collations

`appendCollationName` writes the name of a collation (`insensitiveCollation`, `replaceCollation`,
`replaceInsensitiveCollation`, `.collate(...)`) as it is when it is made of the characters its database accepts
there (`unquotedCollationName`): letters, digits, `_` and `$`, not first on SQLite, and also `#` on Oracle and
SQL Server (every name the databases ship: `utf8mb4_bin`, `Latin1_General_CI_AS`, `BINARY_CI`, `NOCASE`), and as a
quoted identifier otherwise, without an error (the database says whether it exists). PostgreSQL always quotes it: it folds an
unquoted name to lower case.
