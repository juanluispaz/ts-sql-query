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
| [`plainObjects.ts`](./plainObjects.ts) | Whether a value is a plain object (`isPlainObject`: `{}` or `Object.create(null)`, read by its prototype only), whether it can have properties (`isObjectLike`), a property of a value of a driver or of the user (`propertyOf`), read without a cast | every layer, and the messages of the errors |
| [`hiddenProperties.ts`](./hiddenProperties.ts) | What the library keeps under a symbol of its own on an object that isn't of the library, a cache or a mark (`hiddenOf`): the one cast of these reads | the query runners, the SQL data types and the type adapters |

## Invariants and traps

- **Nothing runs on load**, and the questions read no property of the value but `propertyOf`, which is asked for one
  ([`src/CONVENTIONS.md` §1](../CONVENTIONS.md#1-library-objects-and-their-protocol), rule 2).
- **One spelling.** `typeof v === 'object' && v !== null` and a comparison with `Object.prototype` are written only
  here; the lint rule `ts-sql-query/one-spelling` reports them elsewhere.

## How it is tested

Through every layer that asks them: the matrix, `ObjectsWithoutPrototype` and `ErrorMessageValues` in
`test/runners/general/`.
