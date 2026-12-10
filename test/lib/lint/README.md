# The linter

`bun run lint` runs [oxlint](https://oxc.rs/docs/guide/usage/linter) over the repository with the configuration of
[`.oxlintrc.json`](../../../.oxlintrc.json), in about ten seconds (nearly all of them the plugin over `test/db`: `bun run lint src` takes under a second; under npm, the options of oxlint go after `--`, `npm run lint -- -f github`); `bun run lint:types` adds the rules that need the types,
over `src/` and the tooling (`test/lib`, `test/runners`, `test/environments`, `test/bench`; oxlint `--type-aware`, with
tsrs as its engine). Both block in CI (`ci.yml`, `release.yml`) and in the
gates of the agents (CLAUDE.md). A rule enters with the repository clean: the code is fixed, or the exception goes in
`.oxlintrc.json` with its reason, never as an `oxlint-disable` comment in `src/` (`tests:audit` reports one in the
cells as it reports an `eslint-disable`).

The rules of the project that oxlint doesn't have are the plugin of this folder, [`plugin.ts`](./plugin.ts), loaded as
it is (Node strips the types; it imports nothing): linting needs Node 22.18 or later, a requirement of development, not
of the users of the library, who need Node 22. Each message says what to do and why. Their tests are
[`test/runners/general/LintPlugin.test.ts`](../../runners/general/LintPlugin.test.ts): code each rule accepts and code it
reports, run through the oxlint of the repository (its `RuleTester` doesn't run on Bun).

What needs several files (a graph) is a test next to `FolderLayers.test.ts`, with the same parser
([`test/runners/lib/srcModules.ts`](../../runners/lib/srcModules.ts)): `DriversOfThePublicPaths` (a public path that
isn't of a driver loads no driver), `SideEffects` (`sideEffects` of `package.json` and who imports the registry of the
data types) and `RecursiveTypes` (no type alias refers to itself, and none that walks a structure, with a mapped type, `T[K]`, `infer` or a template literal, does through an interface, but the listed exceptions; it doesn't see a cycle of interfaces only, as the fluent API has, nor a reference through a re-export; its fixture, `test/runners/general/recursiveTypes/`, holds a case of each kind it must find and the fluent pair it must not).

What needs the checker over the whole of `src/` is a test too, in `test/runners/general/`: `InstanceofRows` (each
`instanceof` is of a row of `src/CONVENTIONS.md` §5), `AnyWildcards` and `WildcardAliases` (an `any` as a wildcard),
`OverrideParameters` (an override declares the parameters of its base), `NonNullElements` (an `x[y]!` whose element isn't
`undefined`) and `AnyAsBaseline`, a ratchet: the `any`, the `instanceof`, the type predicates and the calls to a generic
bridge (a type parameter only in the return type) of each module of `src/`. It fails when a module has more than its
line of `anyAsBaseline.json` and when it has fewer, so the line follows each step down
(`bun test/runners/lib/anyAsCounts.ts --write`); the tool refuses to raise one but with `--raise <module>`, whose reason
goes in the commit. The casts are counted only by `casts-only-in-bridges`.

The compiler checks the rest: no unreachable code (`allowUnreachableCode: false`) and only syntax that is erased
(`erasableSyntaxOnly`) in `src/`; and `build` compiles the published declarations as a user does
([`scripts/check-declarations.sh`](../../../scripts/check-declarations.sh)).

## The profiles

| Files | Rules |
|---|---|
| everything | the category `correctness` of oxlint, `ts-sql-query/no-void-call` (`void` only before a name, `void query`, or a function written in place that only mentions types for the compiler, `void function (_c: Connection) {}`: before anything else it silences what the expression returns, and a promise is handled, not silenced; off in the `types.negative` cells and `test/templates/`, where the code only runs in the compiler), `ts-sql-query/no-foreign-mutation`, `no-global-assign` and `no-extend-native` (see [What isn't ours](#what-isnt-ours)), `eqeqeq` (no `==` nor `!=`, not even against `null`), `no-unused-vars` (it replaces the old `UnusedImports` test, with `no-underscore-import`), `consistent-type-imports`, `no-import-type-side-effects` |
| `src/` | the rules of the library below, native and of the plugin; with `lint:types`, `no-floating-promises` (a `void` doesn't count as handling it: `ignoreVoid: false`), `no-misused-promises`, `no-base-to-string`, `restrict-template-expressions` and `restrict-plus-operands` (a value of an unknown type is written in a message, in a template or a concatenation, through `valueForMessage`: never `[object Object]`), `no-unnecessary-type-assertion` (a cast or a `!` the compiler doesn't need goes: what stays is a cast with its reason; also in the tooling), `switch-exhaustiveness-check` with `considerDefaultExhaustiveForUnions` (a `switch` over a union without `default` handles every member, so a new member is reported where it isn't handled; one partial on purpose says so with `default: break`), `use-unknown-in-catch-callback-variable` (the error of a `.catch` or a `.then(undefined, …)` is `unknown`, as `useUnknownInCatchVariables` makes it in a `catch`), `only-throw-error`, `require-array-sort-compare`, `no-deprecated` (the library doesn't use its own deprecated API; off in `src/exports/v1/`, where what is deprecated re-exports what is deprecated), `prefer-readonly` (a private field nothing assigns after the constructor is `readonly`), `prefer-const`, `no-useless-assignment` |
| `test/`, `scripts/` (the tooling, the query-runner and environment tests, the cells) | no `.only` (`ts-sql-query/no-focused-tests`: `.only` after `test`, `it` or `describe`, also in a chain, `test.only.each`, and as `test['only']`), every `expect(…)` calls a matcher and one on `resolves` or `rejects` is awaited, returned, the body of an arrow function or an element of the array of a `Promise.all` or `Promise.allSettled` that is (`ts-sql-query/valid-expect`), no import of the root module `typescript` (TypeScript 7 has no API there: `test/lib/tsApi.ts`; `no-restricted-imports` sees a static import, an `import type`, an `export … from` and an `import('typescript')` with a literal text, not a `require` nor an `import` of a template); with `lint:types`, in `test/lib`, `test/runners`, `test/environments` and `test/bench`, `no-floating-promises` with `ignoreVoid: false`, and the rules with types of the category `correctness` as they come, but where `.oxlintrc.json` turns one off for a file, with its reason |
| `test/db/`, `test/templates/` | a minimal profile: `correctness` and the two rules of the tests above, without the rules the audit (`tests:audit`) and the compiler (`validate:tests`) already apply with finer exemptions; `no-unused-expressions` (an `expect(x).toBe` that isn't called is one) and `no-unassigned-vars` stay on in the cells and are off only in `test/templates/`, whose blocks assign what the template declares and write expressions only for the compiler |

The rules of the tests are of the plugin and not those of the vitest plugin of oxlint (`vitest/no-focused-tests`,
`vitest/valid-expect`): those only see a `test` or an `expect` that is a global or imported from `vitest`, and every
test imports them from `test/lib/testRunner.ts`. They read names, and cover the cells too: the audit no longer repeats
them.

Each of `test/lib`, `test/runners`, `test/environments` and `test/bench` has a `tsconfig.json` of its own, which only
extends `test/tsconfig.json` with the folder as its `include`: the rules with types take the nearest `tsconfig.json` of
each file (oxlint's `--tsconfig` doesn't change that), and through `test/tsconfig.json` they would load the whole matrix
(measured: `lint:types` over `src/` alone 0.25 s and 0.33 GB; with the tooling through `test/tsconfig.json` 1.0 s and
4.8 GB; with the tsconfig of each folder 0.32 s and 0.45 GB).

## What isn't ours

`ts-sql-query/no-foreign-mutation`, in the whole repository, reports a change of what isn't ours: an assignment
(`=`, `??=`, …), a `++`/`--` or a `delete` of a member, and `Object.defineProperty`/`defineProperties`/`assign`/
`setPrototypeOf` or `Reflect.set`/`defineProperty`/`deleteProperty`/`setPrototypeOf` on it, when the object is a global
of the environment (a name without a declaration: `JSON`, `console`, `process`, `globalThis`, `Temporal`…), an import of
a package (a driver, `node:*`, `bun:*`; not a relative path nor an alias `#…` of the repository), a `const` that holds
one of them (`const defaults = pg.defaults`) or a `let`/`var` that nothing assigns again, or the prototype of a class
reached from an instance (`x.__proto__`, `x.constructor.prototype`, `Object.getPrototypeOf(x)`,
`Reflect.getPrototypeOf(x)`: every value of the class shares it), and `x.constructor.prototype` itself (`= …`: every
later value of the class gets it). It also reports a listener of `unhandledRejection` or
`uncaughtException` on the process and `process.setUncaughtExceptionCaptureCallback` (the process also through an alias,
`globalThis.process` or an import of `node:process`), and the methods of a driver that change a setting of the whole
process:

| Package | Methods |
|---|---|
| `pg` | `types.setTypeParser` (the parsers of every client that has none of its own) |
| `pg-types` | `setTypeParser` (the same registry) |
| `mysql2`, `mysql2/promise` | `setMaxParserCache`, `clearParserCache` (the cache of the parsers of every connection) |
| `mssql` | `map.register` (the SQL type of a JavaScript type, for every request), `valueHandler.set`, `delete`, `clear` (the conversion of the values of an SQL type, read on every request) |
| `oracledb` | `initOracleClient` (the thick mode, once per process), `registerProcessConfigurationHook`, `registerConfigurationProviderHook`, `traceHandler.setTraceInstance` |
| `bun:sqlite` | `Database.setCustomSQLite` (the SQLite library of the process) |
| `synchronous-promise` | `SynchronousPromise.installGlobally`, `uninstallGlobally` (the global `Promise`) |

The settings that are properties (`pg.defaults`, `oracledb.fetchAsString`, `mssql.Promise`) are assignments, reported
as any other. The other packages the tests use (`mariadb`, `postgres`, `better-sqlite3`, `@electric-sql/pglite`,
`@sqlite.org/sqlite-wasm`, `node:sqlite`, `bun:sql`) have no such method: what they configure belongs to a connection
or a pool. What a call or a `new` gives is a value of its own (`new pg.Client()`, the connection a runner holds), and so
is a parameter: the rule reads the syntax, without types. In the workers of the tests (`bun test --parallel --no-isolate`,
vitest `isolate: false`) a file runs after another in the same process, and what a test changes through an `await` is
seen by any other work of the worker: the test that fails is not the one that changed it. What needs such a change to be
tested runs in a process of its own ([`../ownProcess.ts`](../ownProcess.ts)). `no-global-assign` (`JSON = …`) and
`no-extend-native` (`Array.prototype.x = …`) cover the rest.

Its exceptions, in `.oxlintrc.json` with their reason:

| Files | What they change |
|---|---|
| `test/**/ownProcess/*.ts` | the script of a process of its own, started by its test: nobody else sees what it changes |
| `test/lib/setupTimezone.ts` | `TZ=UTC`, the preload of the tests: the environment the suite is written in, set before any test is loaded |
| `test/lib/tsApi.ts` | `process.exitCode` (option `allow`): when the server of the TypeScript API dies during the work, a tool that opened it ends with a code other than 0 even if the error is swallowed (in a worker of the tests, `bun test --parallel` or vitest, that code doesn't reach the run: the rejected request fails the test) |
| `test/bench/bench.ts` | `process.exitCode` (option `allow`): the bench, a process of its own, fails when a case keeps more memory than its limit |
| `test/lib/coverage/lcovToMonocart.ts` | `globalThis.gc` only when there is none, what monocart needs under Bun (option `allow`) |

`test/lib/setupTemporal.ts` needs none: the polyfill it imports installs itself only where the runtime has no Temporal.

## The rules of the library (`src/`)

Each row says what a rule protects and why. The forms each rule of the plugin recognizes, one by one, are its cases
in [`LintPlugin.test.ts`](../../runners/general/LintPlugin.test.ts): the specification that runs.

| Rule | What it reports | Source |
|---|---|---|
| `oxc/no-async-await` | `async` | CLAUDE.md: the code of `src/` chains promises, so it runs with the synchronous promises of the `-sync` runners |
| `unicorn/no-array-for-each`, `ts-sql-query/no-array-callback` | `forEach`, and the other callbacks of an array (`map`, `filter`, `reduce`, …, `Array.from(items, …)`), with a function written in place or given by its name (`map(toText)`) | CLAUDE.md: a loop replaces a callback, which is garbage on each call |
| `ts-sql-query/indexed-loops` | `for…of` over an array: an array literal, `Object.keys`/`values`/`entries`, `Array.from`, or a name declared as an array | CLAUDE.md: indexed loops; `for…of` stays for a `Map`, a `Set`, an iterator and the code points of a string. Without types it can't know the type of other expressions: a `for…of` over a member (`this.items`) or a call is not reported |
| `ts-sql-query/no-temporary-spread` | a spread of an object or array written in place (`...(c ? { x } : {})`) | CLAUDE.md: no intermediate objects |
| `no-restricted-globals` | `WeakMap`, `WeakSet`, `WeakRef`, `FinalizationRegistry` | CLAUDE.md: no `WeakMap` as a cache |
| `no-restricted-properties` | `Object.freeze`, `Object.seal`, `Object.preventExtensions`, `Symbol.for`, `Symbol.keyFor`, `Error.isError` | CLAUDE.md; CONVENTIONS §4, §5 |
| `ts-sql-query/module-without-side-effects` | at the top level of a module, anything but declarations and values of its own (a call but those of its `allowCalls`, `new` of a class of another module, a read of the environment, a statement) | CLAUDE.md: a module does nothing when it is loaded. Off for `src/typeSystem/registerDataTypes.ts`, the exception |
| `import/no-unassigned-import` | an `import './x.js'`, but the registry of the data types | CLAUDE.md, the same rule |
| `ts-sql-query/no-field-initializer` | a field or an `accessor` with an initializer (not `static`, not `declare`) | CLAUDE.md: constants, marks and state of a class. Exceptions in the configuration: the protected options of a connection (API), a function bound to the instance in a query runner (what it hands to a `.then` or the driver on each query, created once), and `TypeAdapterContextImpl` (measured, CONVENTIONS §2.3) |
| `typescript/parameter-properties` | `constructor(private x: T)` | CLAUDE.md: state is a field created in the constructor |
| `ts-sql-query/no-hash-private` | a `#` member | CONVENTIONS §3.2 |
| `ts-sql-query/no-prefixed-names` | a function, constant, type, class, field or method whose name starts with `_` (a parameter that isn't used, and a type parameter, keep theirs) | CONVENTIONS §3.1, §3.4 |
| `ts-sql-query/typed-operation-names` | a cast to `keyof Sql…` (`as keyof SqlOperation`, `<keyof SqlBuilder>x`), and `as string` or `as OperationName` of an `operationName()` | CONVENTIONS §3.4: the name of an operation is typed, so the compiler catches a rename |
| `ts-sql-query/impl-written-in-constructor` | `[impl]` written on another object than `this`, or outside a constructor | CONVENTIONS §2.2 |
| `ts-sql-query/no-underscore-import` | an import whose name starts with `_` | an unused import would hide from `noUnusedLocals` |
| `ts-sql-query/no-export-all` | `export *` | CLAUDE.md: a re-export lists its names |
| `ts-sql-query/sql-literal-in-runner` (`src/queryRunners/`) | a text or template that starts as an SQL statement other than one of a transaction | CLAUDE.md: the golden rule. A tripwire, not a proof: the known exceptions go in its `allow` list with their reason |
| `no-console` | `console.*`, but in `ConsoleLogQueryRunner` | |
| `no-restricted-imports`, `typescript/triple-slash-reference` | an import of `bun` or `bun:sqlite` but in the five query runners of Bun (an exception in `.oxlintrc.json`), and a `/// <reference …>` | src/queryRunners/README.md, "The types of Bun": the types of Bun declare its globals for the whole program of the library, which runs on Node too; only the runners of Bun take and give them, and `bun run validate` compiles `src/` without them too (`tsconfig.withoutBun.json`) |
| `ts-sql-query/no-global-promise` | `new Promise` and the static methods of the global `Promise`, however it is reached | CLAUDE.md: the same code runs with the promises of the query runner (`SynchronousPromise` in the `-sync` runners); a global promise in that chain breaks `sync()` without the compiler seeing it. Off for the runners of drivers that are asynchronous (mysql2, oracledb, mssql) and `processTimeZone.ts`, which only they call |
| `ts-sql-query/library-errors-only` | `new Error(…)`, `TypeError`, `RangeError` and the other errors of the platform (with or without `new`), also as `globalThis.Error`, through a `const` that holds one and in `Reflect.construct(Error, …)` | CONVENTIONS §5: an error of the library is a `TsSqlError`, which the documentation promises. Off for `sqliteTemporalFunctions.ts`, whose functions the library registers in SQLite (they throw for SQLite), and `src/exports/v1/` |
| `ts-sql-query/marks-in-vocabulary` | `declare const x: unique symbol` and `declare static readonly x: unique symbol` outside `src/vocabulary/marks.ts`, and an import of that module without `import type` | CONVENTIONS §4.1. Off in `src/undistributed/`, whose simplified view reads on its own |
| `ts-sql-query/one-spelling` | `typeof x === 'object' && x !== null` and its truthy forms, a comparison with `Object.prototype` outside `src/objects/plainObjects.ts`, and a class whose name ends with `Type` compared with a value in the cheap forms (an `instanceof`, its constructor, the class itself); a comparison by identity that stays goes in its `allow` list, with its reason, which `test/runners/general/InstanceofRows.test.ts` reads too: that test finds the class with the checker, however it arrives, in every form | CONVENTIONS §5, one spelling per question: `isObjectLike`, `isPlainObject` and the family bits. The family bits are computed with `prototype instanceof base` and the public `static is` with `instanceof this`, which it doesn't report. It reads names |
| `ts-sql-query/no-object-create` | `Object.create(x)` (also `Object['create']`) with `x` other than `null`, and `Object.create(null)` outside `emptyDictionary` | CONVENTIONS §1.8 and §2.7: an object created from another inherits its `[impl]`. Off for `src/nodes/ValueSourceNode.ts`, whose `copyOfNode` copies a node of any class (a node is an impl, without an `[impl]` of its own) |
| `ts-sql-query/casts-only-in-bridges` | every cast (`x as T`, `<T>x`; not `as const` nor `as unknown`, whose cast is the `as` after it; `as never` is reported even in a bridge) and the implementation of overloads that gives back a parameter as it is, outside the bridges of its list, each with its reason and its `count` | CLAUDE.md, "Lint": every cast stays in a closed list, each with its reason; an agent imitates the cast it sees |
| `ts-sql-query/any-only-as-wildcard` | an `any` that is the type of a value; `any` stays only as a wildcard (the argument of a reference to a type that doesn't give it back as a value, the branch of a conditional that detects `any`, a pattern, a constraint of a type, a hole of a template literal type). One that stays goes in its `allow` list, with its reason and its `count`. An alias imported from another module that gives back its argument needs the types: `test/runners/general/AnyWildcards.test.ts` | CLAUDE.md, "Lint": a value of type `any` turns the compiler off wherever it goes, a cast nobody sees |
| `ts-sql-query/overload-implementation-unknown` | an `any` in the signature of the implementation of overloads: it takes `unknown` or what its body needs, and gives `unknown`; its `allow` list holds the bodies that pass their value on to another overloaded method | `src/COMPILER.md`, "Less branching" |
| `ts-sql-query/never-only-as-empty` | a parameter declared `never` (or an array or tuple of `never`) in a signature that is called; `never` as the empty type (the rest of the top type of a function in a constraint, a conditional or an alias) isn't reported | `src/COMPILER.md`, "The top of a function parameter is `never`"; `src/CONVENTIONS.md` §6 |
| `ts-sql-query/non-null-where-proven` | a `!` the code around it doesn't prove: it accepts `a[i]!` in an indexed loop over the same `a` and `o[k]!` in a `for…in` over the same `o`, when nothing in between writes or shrinks them. That the element isn't `undefined` is checked with the types by `test/runners/general/NonNullElements.test.ts`. An entry of the `allow` list whose `!` is gone is reported | CLAUDE.md, "Lint": a `!` the code doesn't prove is rewritten so the type says it, or goes in the `allow` list of the rule in `.oxlintrc.json`, by its file, the function it is in (as `casts-only-in-bridges` names it) and the expression (the text, with its spaces collapsed), with its reason |

The rules with types of the category `correctness` that the library didn't choose are off, with their reason in the
configuration.

### An `any` that flows on

A value of type `any` that is assigned, passed, returned, called or read turns the compiler off where it arrives: a cast
nobody sees. With `lint:types`, `typescript/no-unsafe-assignment`, `no-unsafe-argument`, `no-unsafe-return`,
`no-unsafe-call` and `no-unsafe-member-access` apply to the whole of `src/` (the function of the user of a recursive
select gives `unknown`, and `buildRecursive` recognises the select or the condition by its class).
`typescript/no-explicit-any`, which rejects every `any`, also as a
wildcard, applies to the folders without any: `objects/`, `sqlBuilders/`, `sqlDataTypes/`, `typeAdapters/`, `values/`.
The native rules have no list of exceptions by function, so what the platform types `any` is given its type where it
enters: `Object.create(null)` through `emptyDictionary<T>()` (`objects/plainObjects.ts`), `Reflect.getPrototypeOf`
(typed `object | null`) instead of `Object.getPrototypeOf`, and `JSON.parse` into a variable typed `unknown`.

## Rules that keep what is already true

Rules that entered with 0 reports: what the code already does, which nothing checked before. They apply to the whole
repository (the ones with types, under `lint:types`, to `src/` and the tooling), but two only to `src/`, which have
reports in the tooling.

| Group | Rules | Why |
|---|---|---|
| No garbage | `oxc/no-accumulating-spread`, `no-useless-call`, `unicorn/no-useless-promise-resolve-reject`, `unicorn/prefer-date-now`; in `src/`, `oxc/no-map-spread` | CLAUDE.md: no intermediate objects nor calls the work doesn't need |
| TypeScript of today | `typescript/ban-ts-comment`, `typescript/prefer-ts-expect-error`, `typescript/no-namespace`, `oxc/no-const-enum`, `typescript/no-require-imports`, `typescript/no-unnecessary-type-constraint`, `typescript/no-confusing-non-null-assertion`, `typescript/no-non-null-asserted-nullish-coalescing`, `unicorn/prefer-node-protocol`, `no-var`; with types, `typescript/no-unnecessary-template-expression`, `typescript/no-unsafe-enum-comparison`, `typescript/related-getter-setter-pairs` | CLAUDE.md: what stays in the code makes sense today; the compiler is not silenced: no `@ts-ignore` nor `@ts-nocheck`, and a `@ts-expect-error` (the negative-type cells) only with its description; in `src/` none, not even with its description, but in `src/undistributed/statementConformance.ts`, never run, whose checks that a class that doesn't serve its state fails are its `@ts-expect-error` |
| Errors and promises | `no-throw-literal`, `preserve-caught-error` (an error thrown again in a `catch` keeps its `cause`), `promise/no-return-in-finally`, `promise/no-multiple-resolved`, `prefer-promise-reject-errors`; in `src/`, with types, `typescript/prefer-promise-reject-errors` | CONVENTIONS §5: an error is an `Error` |
| Correctness | `symbol-description` (CONVENTIONS §4: `Symbol('ts-sql-query.…')`), `radix`, `no-implied-eval`, `no-unmodified-loop-condition`, `no-self-compare`, `no-prototype-builtins`, `no-constructor-return`, `no-inner-declarations`, `no-new-wrappers`, `no-object-constructor`, `no-sequences`, `no-proto`, `no-empty`, `no-unexpected-multiline`, `oxc/misrefactored-assign-op`, `oxc/bad-bitwise-operator`, `unicorn/no-accessor-recursion`, `unicorn/no-array-fill-with-reference-type` | What is almost always a mistake |

The plugin `promise` of oxlint, which these rules need, brings its rules of the category `correctness`;
`promise/no-callback-in-promise` is off: it takes for a callback of Node any function named `callback` called in a
promise, as the function of a transaction a runner hands to the driver.

## Adding a rule

A native rule goes in `.oxlintrc.json`, in the profile it applies to. A rule of the plugin goes in `plugin.ts`, with a
message that says what to do and where the rule is written, and its cases in `LintPlugin.test.ts`. Either way, run it
over the repository first: each report is fixed (in commits of their own, by kind of rule, without changing behaviour)
or becomes an exception of the configuration with its reason.
