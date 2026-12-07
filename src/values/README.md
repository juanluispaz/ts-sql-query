# The values of JavaScript

This folder has what the library knows of the values of JavaScript it sends and reads, without a query: the ISO
calendar and the texts of a date and a time, the forms of an exact decimal, what a plain object is, and Temporal (`temporal/`): how the library
reaches it, the text it sends of each value and what it accepts reading. It sits low in the order of the layers
([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)): at run time it imports only the errors, and
the connections, the SQL builders, the query runners and the type system read it. Read the
[README of `src/`](../README.md) for the place of each layer. The design of the temporal values (what each one is,
which zone completes it) is in [CONTRACT.md §7](../queryRunners/CONTRACT.md#7-dates-and-times); the options of the
methods of the Temporal data types are in [`typeSystem/temporalOptions/`](../typeSystem/README.md#the-files).

## The files

| File | What it has | Who reads it |
|---|---|---|
| [`calendar.ts`](./calendar.ts) | The ISO calendar: `pad`, `yearText`, `isLeapYear`, `daysInMonth`, the patterns of a text of a date and time (`dateTimeTextPattern`, `dateTimeTextWithEraPattern`, which accepts PostgreSQL's era `BC`), and `setTheHourOfALocalDate` | the connections, the text of a date, Temporal, the Oracle parameter types, the SQLite functions |
| [`utcDateTimeText.ts`](./utcDateTimeText.ts) | The text of a `Date` from its UTC getters (`utcDateText`, `utcTimeText`), its reading back (`parseUtcDateTimeText`), and `isDateTimeTextOutOfCalendar` | the connections, the parameter types |
| [`plainObjects.ts`](./plainObjects.ts) | Whether a value is a plain object (`isPlainObject`): `{}` or `Object.create(null)`, read by its prototype only; whether it can have properties (`isObjectLike`), a property of a value of a driver or of the user (`propertyOf`), read without a cast, and the value written in the message of an error (`valueForMessage`: never `[object Object]`) | the projections and the columns of a query, `MockQueryRunner`, the parameter types of MySQL/MariaDB, the options of Temporal and of the drivers, the messages of the errors of the values |
| [`exactDecimalValues.ts`](./exactDecimalValues.ts) | The forms of an exact decimal (its text, a dnum, a scaled bigint) and the conversions between them | `AbstractConnection`, `OracleDBQueryRunner` |
| [`exactDecimalParams.ts`](./exactDecimalParams.ts) | The precision and scale of the text of a decimal sent (`exactDecimalDigitsOf`), and its rejection (`rejectExactDecimalParam`) | the parameter types of MySQL/MariaDB, SQL Server and Oracle |
| [`temporal/temporal.ts`](./temporal/temporal.ts) | The Temporal object read from the global object at run time (`temporalFor`, `temporalIfAvailable`), and whether a value is a Temporal value of any type (`isTemporalValue`); its types are in [`vocabulary/temporalTypes.ts`](../vocabulary/temporalTypes.ts) | every module that converts a Temporal value |
| [`temporal/plainDateTimeText.ts`](./temporal/plainDateTimeText.ts) | Reading a value without zone, an instant and a zoned date and time from the text a database gives, keeping every digit up to the nanosecond; the text of a date, a time and a zoned date and time | the connections, the SQL builders |
| [`temporal/instantValues.ts`](./temporal/instantValues.ts) | Whether a value is an instant or a zoned date and time, and the wall clock in UTC of an instant | the parameter types, a query runner, the SQL builders |
| [`temporal/durationValues.ts`](./temporal/durationValues.ts) | A duration: its ISO 8601 text, the forms the drivers give, and its parts (`DurationParts`) | the connections, the SQL builders, the parameter types, `OracleDBQueryRunner` |
| [`temporal/temporalReference.ts`](./temporal/temporalReference.ts) | The date a value that is only a part of one is stored in (`dayOfStoredYearMonthsOf`, `yearOfStoredMonthDaysOf`, `dateOfStoredTimesOf`), checked | the connections, the SQL builders, the Oracle parameter types |

The text of a Temporal value without zone and the result columns a query runner reads as text are in
[`queryRunners/plainTemporalValues.ts`](../queryRunners/plainTemporalValues.ts), because they read the context of the
query.

## Invariants and traps

- **Nothing runs on load.** These modules declare constants and functions; the rule and its one exception are in
  [CLAUDE.md](../../CLAUDE.md) ("A module does nothing when it is loaded").
- **A text read keeps every digit** up to the nanosecond: a value read is the value the database has.

## How it is tested

`test/runners/general/` has a test per module of Temporal (`DurationValues`, `DurationTotal`, `DurationSum`,
`InstantValues`, `InstantOptions`, `PlainTemporalValues`, `PlainTemporalDifference`, `PlainYearMonthValues`,
`ZonedDateTimeValues`, `OracleStoredTimes`); the rest is checked through the matrix (`marshalling.*`, the
`select.*-decimal` and temporal files of each cell) and the environment tests
([`test/ENVIRONMENT_TESTS.md`](../../test/ENVIRONMENT_TESTS.md)).

## Casts that stay

- `durationValues.ts` gives Temporal's `Duration.from` an object read from JSON.
