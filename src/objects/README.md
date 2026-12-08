# The objects of JavaScript

This folder has the questions every layer asks of a value of JavaScript it receives (from the user, a driver or the
configuration) before reading it: whether it is an object that can have properties, whether it is a plain object, and
one of its properties. Each question has one spelling, this one ([`src/CONVENTIONS.md` §5](../CONVENTIONS.md#5-recognising-things-at-run-time)).
It is the lowest level of the order of the layers ([`src/CONVENTIONS.md` §7](../CONVENTIONS.md#7-where-each-thing-lives)),
below the errors and the values, which both ask these questions: it imports nothing. Read the
[README of `src/`](../README.md) for the place of each layer.

## The files

| File | What it has | Who reads it |
|---|---|---|
| [`plainObjects.ts`](./plainObjects.ts) | Whether a value is a plain object (`isPlainObject`: `{}` or `Object.create(null)`, read by its prototype only), whether it can have properties (`isObjectLike`), a property of a value of a driver or of the user (`propertyOf`), read without a cast; an empty dictionary (`emptyDictionary`: `Object.create(null)` with the type it has, a dictionary without a prototype) | every layer, and the messages of the errors |
| [`hiddenProperties.ts`](./hiddenProperties.ts) | What the library keeps under a symbol of its own on an object that isn't of the library, a cache or a mark (`hiddenOf`): the one cast of these reads | the query runners, the SQL data types and the type adapters |

## Invariants and traps

- **Nothing runs on load**, and the questions read no property of the value but `propertyOf`, which is asked for one
  ([`src/CONVENTIONS.md` §1](../CONVENTIONS.md#1-library-objects-and-their-protocol), rule 2).
- **One spelling.** `typeof v === 'object' && v !== null` and a comparison with `Object.prototype` are written only
  here; the lint rule `ts-sql-query/one-spelling` reports them elsewhere.
- **`hiddenOf` believes the type it is given.** Nothing ties the type of a read to the key: a read of a symbol with
  another type than the one its module keeps there compiles, and gives a value of another shape. The keys stay with
  the module that keeps the value (a module-local `…Key`), or are given only to the one that reads them with the same
  type (`keptByValueWhenNull` of the type adapters, the key of `keptDerivedOfSqlDataType`). Typing the key with its
  value (a key created by a function of this folder) would tie them, at the price of a call on load in each module that
  declares one, which the rule of the modules without side effects doesn't allow; so it stays a rule of review.
- **`hiddenOf` costs on the code of each query.** Its one read serves every key and every holder, so the engine sees
  it megamorphic, where a read with its constant key at its own site is not. Moved there, the reads of the type adapter
  of a class, of its families and of its computed class (each operation, each value of a result) made the bench
  slower: `read.*` and `run.*` +12 to +27 % on Bun, and still +2 to +7 % through a function per interface that only
  returns its argument. Those reads keep their cast with the constant key, in the module of the symbol
  ([`src/CONVENTIONS.md` §4.3](../CONVENTIONS.md#4-marks-and-symbols)). The reads of the native name of a SQL data
  type, of what a query runner derives from it (`sqlDataTypes/sqlDataTypeNames.ts`) and of the question of a type
  adapter for `valueWhenNull` (`typeAdapters/adapterQuestions.ts`) stay with `hiddenOf`: written with the constant key
  at their site, `build.*`, `convert.*`, `read.*` and `run.*` changed within the noise of the bench (±3 % on Bun).

## How it is tested

Through every layer that asks them: the matrix, `ObjectsWithoutPrototype` and `ErrorMessageValues` in
`test/runners/general/`.
