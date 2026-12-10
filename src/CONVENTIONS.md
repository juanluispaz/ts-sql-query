# The conventions of `src/`

The criteria the code of the library follows: how its objects are recognised and hold their state, how things are
named, marked and recognised at run time, how the types stay cheap for the compiler, and where each file lives. It is
written for whoever maintains `src/`, person or agent. Read it whole before changing `src/`, together with
[`CLAUDE.md`](../CLAUDE.md) (the rules of the library) and the [map of `src/`](./README.md). When the code and this
document disagree, the code is what is wrong: bring it to these rules, or propose to change the rule with its reason.

Each rule says what to do and why, with the smallest example where a line of code says it better than the words.
What `CLAUDE.md` already says is not repeated here: no `async`/`await` in `src/`, indexed loops, no garbage on the code
that runs on each query, comments only for what the code can't say, no recursive types, a module does nothing when it
is loaded, and the constants, marks and state of a class
([`CLAUDE.md`, "Other library rules"](../CLAUDE.md#other-library-rules) and
["Module / TypeScript conventions"](../CLAUDE.md#module--typescript-conventions)). Say "data type", never "kind", for
the type of a value.

## 1. Library objects and their protocol

An object of the library is anything the library made and the user holds: a value source, a table, view, values or
`with`, a query, a raw fragment, `Default`. Everything else the user hands in is a value.

1. **An object of the library is recognised with `instanceof` of its root class, never by the name of a property nor
   because it has a method.** A key is copied by a spread, and any object of the user can have a method with any name:
   a user's object with a method the library calls must not write SQL.

   ```ts
   if (value instanceof LibraryObject) { /* ours */ }      // not: typeof value.toSql === 'function'
   ```

2. **The library never reads a property of a value of the user to learn what it is.** Only `typeof`, `instanceof`
   and the checks of the platform that read no property (`Array.isArray`, `Object.getPrototypeOf`). A getter, a
   `Proxy` or a JSON with odd keys must not change the SQL nor make it fail. A value of the user goes to the database
   as a parameter, never as text of the SQL; what a request can name (a column of an order by, a key of a dynamic
   filter) is resolved against what the developer declared or a closed list.

   ```ts
   if (typeof value === 'object' && value !== null && !(value instanceof LibraryObject)) { /* a value */ }
   // never: value.__operation, value[impl] !== undefined, 'toSql' in value
   ```

3. **Every part of a query is a `QueryPart`; a part that writes its own SQL is a `SqlPart`.** The methods of the
   protocol are mandatory, with their neutral answer in the base: no optional methods, no
   `typeof x.m === 'function'`, no `Has…` interfaces. What a part lacks is reported by the compiler, not discovered by
   a check at run time.

   ```ts
   export abstract class QueryPart {
       contains(_sqlBuilder: SqlBuilderForWalks, _search: Search): boolean { return false }   // neutral answer, overridden where it applies
       // addWiths, registerTableOrView, registerRequiredColumn, getOldValues, getValuesForInsert, isAllowed
   }
   export abstract class SqlPart extends QueryPart {
       abstract toSql(sqlBuilder: SqlBuilder, context: SqlBuildContext, forceTypeCast: boolean): string
   }
   ```

4. **A value of the user is classified once, where it enters** (when the node, the fragment or the query is created),
   with `operandOf`: the `[impl]` of an object of the library, or the value as it is. The SQL builder receives parts,
   never the objects the user holds; while writing SQL the only question is `instanceof SqlPart` (or of the class of
   the part). It is cheaper than asking on each write, and the writer reads one shape. What the SQL builder reads from
   what the user declared (a projection, the values of a set) is classified where it reads it.

   ```ts
   this.operand = operandOf(value)                   // at creation
   if (operand instanceof SqlPart) { … } else { … }  // while writing: a part, or a value that goes as a parameter
   ```

5. **A walk receives the SQL builder, and what changes it is said in the call**: a literal of the walk, always given
   (never an optional parameter with a default, which an override would drop without an error), or a `Search` constant
   for `contains`. Never an object of flags made for the walks, a marked object or an `Object.create` of the SQL
   builder: a new question is a constant, a new variant a member of the literal ([nodes, "The walks"](./nodes/README.md#the-walks)).

   ```ts
   part.contains(this, aggregatesOfThisQuery)                   // a Search constant, not an object of flags made for the call
   registerRequiredColumnOf(value, this, columns, tables, 'outsideAggregates')
   ```

6. **The modules of the protocol import nothing at run time.** `nodes/queryPart.ts` imports at run time only
   `nodes/impl.ts`, and `nodes/impl.ts` imports nothing; the rest is `import type`. Classes of several folders extend
   them while they load, and an import cycle would leave a class without its base (TDZ).

   ```ts
   import { impl } from './impl.js'                                   // nodes/queryPart.ts: its only value import
   import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
   ```

7. **An internal part that only exists while the SQL is written (a wrapper of an operand) is a `SqlPart` without a
   facade.** It carries no `[impl]`: the user never holds it.

   ```ts
   class UuidTextAsTextOperand extends SqlPart { … }    // not: a value source made only to be written
   ```

8. **A part that refers to another is created as a part of its own** (`new …Node(other)`), never with `Object.create`
   of the other nor with closures assigned to it. It would inherit the other's `[impl]`, and closures are garbage on
   each query.

   ```ts
   new SelectColumnReferenceNode(column)    // not: Object.assign(Object.create(column), { toSql: () => … })
   ```

## 2. Internal state

1. **What the library keeps on an object the user holds, declares or extends goes under one key, `[impl]`.** Tables,
   views, values and `with`s (with the columns of the user), value sources (with the methods of a data type of the
   user), queries, connections: with a symbol key no name of the user is reserved, and `for…in` and `Object.keys` see
   only the user's.

   ```ts
   class Customer extends Table<DBConnection, 'Customer'> {
       __name = this.column('__name', 'string')     // a column of the user: nothing of the library can collide
   }
   ```

2. **`[impl]` is written once, in the constructor of the root class, and never changes** (lint:
   `ts-sql-query/impl-written-in-constructor`). On value sources, queries,
   raw fragments and `Default`, by assignment, because `Object.defineProperty` costs on objects created on each query;
   `Default` is one object, and its part is one shared part. On tables, views, values and `with`s, non-enumerable, so
   a spread copies only the columns; on connections too, created once, so a log of the connection shows only its own
   properties.

   ```ts
   constructor(node: ValueSourceNode) { this[impl] = node }                 // value source, query
   constructor(template, params) { this[impl] = new RawFragmentPart(template, params) }   // raw fragment
   constructor() { this[impl] = defaultPart }                               // Default: the one part of every Default
   Object.defineProperty(this, impl, { value: tableOrViewImpl })             // table, view, values, with, connection
   ```

3. **The `[impl]` object is an instance of an internal class with plain names, its fields written in the constructor
   (or the copy constructor), always in the same order.** One shape per class gives monomorphic reads, and there is
   nothing to collide with. A value source's `[impl]` is its node; a query's, its data, which the SQL builder reads.

   ```ts
   class TableOrViewImpl extends QueryPart {
       name: string
       as: string | undefined
       forUseInLeftJoin: boolean
       …
       constructor(name: string) { super(); this.name = name; this.as = undefined; this.forUseInLeftJoin = false; … }
   }
   ```

   One exception, measured: the context of the type adapters (`TypeAdapterContextImpl`), created on each construction
   of a query, initialises its fields in their declaration, the constants (`param = undefined`,
   `output = 'resultColumn'`) and two that aren't (`own = new QueryParamImpl()`, `state = this.own`); the
   constructor writes only what it receives. It is created faster so (writing every field in the constructor made
   `build.select-joins` 5 to 8 % slower), and a `declare` field written in the constructor is slower still
   ([`README.md`](./README.md)). The nodes and the other objects of a construction (`SqlBuildContext`, the contexts of a
   query, the data of a query) write every field in the constructor. The lint rule `ts-sql-query/no-field-initializer`
   checks it; `.oxlintrc.json` turns it off for the whole file of `TypeAdapterContextImpl`, which is what was
   measured.

   A second exception, measured: the metadata a type adapter keeps for a column of the result (`QueryResultColumnImpl`,
   created for each column of each construction) isn't a field of its constructor, but a property defined the first
   time an adapter keeps something, not enumerable so a copy of the column doesn't show it. Created in the constructor
   it made `build.select-simple` 5 to 8 % slower, for metadata that few columns have. The lint has nothing to turn off:
   the field is `declare`, and `getMetadata` reads it as maybe missing.

   Another exception: a constant read from an instance is a method of the prototype ([`CLAUDE.md`](../CLAUDE.md#module--typescript-conventions)),
   but the `type` of the data of a select (`PlainSelectData`, `CompoundSelectData`) is a getter of the prototype. A
   getter keeps `type` a property of a literal type, so `data.type === 'plain'` still narrows the union `SelectData`,
   which a method can't do, and, on the prototype, it isn't created again in each data as a field would be.

   ```ts
   class PlainSelectData extends AbstractSelectData { get type(): 'plain' { return 'plain' } … }
   ```

4. **Inside an internal object (an impl, a node, the data of a query, a context, the SQL builder) there are no
   prefixes.** `private`/`protected` say what is private; `src/exports/` says what is public (section 3). The impl
   has no user names to share its space with, so a prefix would reserve nothing.

   ```ts
   class TableOrViewImpl extends QueryPart { name: string; alias: string | undefined; … }   // not: __name, __as
   ```

5. **An object is recognised by its class, never because it has a key** (section 1, rule 1, and section 5). A spread
   or an object of another copy of the package then fails clearly instead of being half accepted.

6. **What is computed once for an object with `[impl]` is a declared field of its impl, initialised to `undefined`.**
   Not a symbol added later: the object has its shape from its creation. A module symbol as a cache is only for
   objects the library doesn't own (the user's projection, the object of a SQL data type, a connection of the driver).

   ```ts
   class ColumnNode extends ValueSourceNode {
       escapedName: string | undefined
       constructor(…) { super(); …; this.escapedName = undefined }   // filled the first time it is written
   }
   ```

7. **Never create an object with `Object.create` of another that has `[impl]`.** It would inherit its `[impl]`; create
   one with its own (section 1, rule 8; lint: `ts-sql-query/no-object-create`, which allows only `Object.create(null)`).

8. **Public types never declare `[impl]`.** A public class keeps its run-time root hidden from TypeScript behind
   `rootHiddenFromTypeScript` of `nodes/impl.ts`, so its type has no `[impl]`; the internal types declare it with
   `HasImpl<I>`. Neither the `.d.ts` nor the autocompletion of the user shows it.

   ```ts
   export interface HasImpl<I> { readonly [impl]: I }    // internal; Table, ValueSource… never mention it
   const ValuesRuntime = rootHiddenFromTypeScript<abstract new (name: string, values: object[]) => object>(ValuesRoot)
   ```

The protected options of a connection that the user overrides in a subclass are API and stay named members of the
connection ([`CLAUDE.md`](../CLAUDE.md#module--typescript-conventions)); the internal hooks between the connections of
the library go to its `[impl]`.

## 3. Naming

1. **No prefixes.** No `_` nor `__`, nor any other prefix that says "internal", on a function, constant, type, class,
   field or method (the only `_` is the one of rule 5, and a type parameter may keep one, like `type T<_TABLE>`; lint:
   `ts-sql-query/no-prefixed-names`). What is public is what
   `src/exports/` re-exports (checked by `PackageExports.test.ts`), and who calls a member is said by `private` and
   `protected`: a prefix would repeat it.

   ```ts
   export function isIntClass(type: DataTypeClass): boolean      // not: __isIntClass, nor _isIntClass
   ```

2. **What is private to a class is marked with `private` or `protected`, never with `#`** (lint:
   `ts-sql-query/no-hash-private`). `private` when only the
   class reads it (its copy constructor included), `protected` when a subclass does. A `#` field can't be written by a
   copy constructor that skips the constructor, nor read by the SQL builder, nor through a `Proxy`.

   ```ts
   private readonly sqlBuilder: SqlBuilder      // not: #sqlBuilder, nor private __sqlBuilder
   ```

3. **The implementation of something public is named for what it does, not as the public name with a prefix.**

   ```ts
   export function registerDataTypeNamed(…)    // behind the public registerDataType; not __registerDataType
   ```

4. **The SQL builder names its members like any other class: no prefix.** Its visibility says who calls it: public is
   a member of the interface `SqlBuilder` (what other folders call, in a group named by its consumer:
   `SqlOperation`, `SqlBuilderForQueryBuilders`, `SqlBuilderForNodes`, `SqlBuilderForConnections`,
   `SqlBuilderWiring`, `SqlBuilderForItsParts`), `protected` a hook a dialect overrides or another link of the chain
   calls, `private` a helper of its file (checked by `SqlBuilderBoundary.test.ts`). The verb says the role:

   | Form | Role | Example |
   |---|---|---|
   | the name of the operation | a member of `SqlOperation`: what a node writes, named also as a string (`keyof SqlOperation`) | `equals`, `concat`, `addDuration` |
   | `build…` | a whole query or clause | `buildSelect`, `buildUpdateFrom` |
   | `append…` | a piece inside a clause, returned as text | `appendParam`, `appendColumnAlias` |
   | `support…` | a capability of the database, yes or no | `supportTableAliasWithAs` |
   | `needs…` | a decision for one query | `needsParenthesis` |
   | `uses…` | a choice of the dialect between two correct emissions | `usesUpdateOldValueInFrom` |
   | `is…`, `has…` | a question about a value or a query | `isReservedKeyword`, `hasOrderBy` |
   | a noun (`…Keyword`, `…Function`, `…Value`) | a fixed piece of SQL of the dialect | `exceptKeyword`, `trueValue` |

   The table isn't exhaustive: a question can also be a phrase with its verb (`zonedKeptAsText`, `nativeBoolean`,
   `writesTheDeclaredAlias`). An operation whose name would be a reserved word, and a method that would take the name
   of a function or constant of its module, gets a name of its own (`inList`, `defaultKeyword`, `trueLiteral`;
   `parenthesisedOperations`, `appendCollationName`); `inList` also writes the `in` of a subquery and of a value
   source, the list in parentheses SQL gives an `in`. A literal that names an operation is typed `keyof SqlOperation` (or `OperationName`), never
   cast (lint: `ts-sql-query/typed-operation-names`), so the compiler catches a rename.

   ```ts
   equals(context: SqlBuildContext, receiver: SqlPart, value: unknown, typeClass: DataTypeClass): string
                                                    // an operation: in SqlOperation, the nodes call it
   protected supportTableAliasWithAs(): boolean     // a hook: a dialect overrides it
   private appendCompoundOperator(…): string        // a helper of its file
   ```

5. **A parameter that isn't used starts with `_`,** as `noUnusedParameters` expects.

6. **A name says what the thing is or does for whoever reads it.** No `utils`, `helpers`, `misc`, `data2`. A name that
   appears in an error of the user (a type, a mark) is written to be read in that error.

## 4. Marks and symbols

1. **A mark that exists only for TypeScript is `declare const x: unique symbol`, in a module that only has types**
   (`vocabulary/marks.ts`), imported with `import type` (lint: `ts-sql-query/marks-in-vocabulary`). The file then says it doesn't exist at run time, and a value
   import fails on load instead of reading `undefined`. A mark is never a string key: a symbol key stays out of
   `keyof … & string` (the columns and projections) and can't collide with a name of the user. The one string key on
   purpose is the message of a `CompileError`.

   ```ts
   export declare const sourceKind: unique symbol              // vocabulary/marks.ts
   declare readonly [sourceKind]: 'table'                      // in a class
   ```

2. **A key read at run time is a real `Symbol`, declared in the module of the protocol that reads it.** The static
   hooks of the data type classes next to the code that reads them, never in the module of the marks.

   ```ts
   export const computedType: unique symbol = Symbol('ts-sql-query.computedType')   // with the code that reads it
   ```

3. **A cache is a field of the impl** (section 2, rule 6). **Only on an object that isn't of the library** is it a
   module-local symbol named `…Key`, set with a non-enumerable `defineProperty` and read with `hiddenOf<T>(holder, key)`
   (`objects/hiddenProperties.ts`, the one cast of these reads), after `Object.hasOwn` where a prototype could mislead.
   The type given to `hiddenOf` is the one the module of the symbol keeps there: only that module, or the one that
   receives the key from it, reads it. Its description says its owner, so a debugger shows whose it is.
   The exception, measured: a read on the code that runs for each operation or each value of a query is written with
   its constant key at its own site, with the cast in the module of the symbol (`(holder as { [key]?: T })[key]`):
   the one read of `hiddenOf` serves every key and every holder, so the engine sees it megamorphic, and moved there
   such reads made the bench slower ([`objects/README.md`](objects/README.md#invariants-and-traps)). A read that the
   bench doesn't see change stays with `hiddenOf`.

   ```ts
   const nativeCacheKey: unique symbol = Symbol('ts-sql-query.nativeCacheKey')  // a cache on the object of a SQL data type
   ```

4. **Never `Symbol.for`** (lint: `no-restricted-properties`). It makes a mark forgeable and lets a cache of another version of the package be read as
   ours; one copy of the package per program (section 8).

   ```ts
   export const impl: unique symbol = Symbol('ts-sql-query.impl')     // not: Symbol.for('ts-sql-query.impl')
   ```

5. **The name of a mark is chosen for how it reads in an error.** It says what the mark is (`[sourceKind]`,
   `[queryState]`, `[valueSource]`, `[tableOrView]`, `[database]`), and one mark has one role.

   ```ts
   // Property '[valueSource]' is missing in type …      not: Property '[isValueSourceObject]' is missing …
   ```

## 5. Recognising things at run time

One way per question; never two spellings for the same question (lint: `ts-sql-query/one-spelling` for the object,
the plain object and the data type, `ts-sql-query/library-errors-only` for the errors of the library).

| Question | How | Why |
|---|---|---|
| Which data type, which family? | The family bits of the class: `isIntClass(classOf(vs))` (`typeSystem/familyQuestions.ts`); the SQL data type with the questions of `typeSystem/sqlFamilyQuestions.ts`. If the question is missing, add its bit | One bit answers a whole family whatever the class, also a data type of the user or an adapted subclass, without walking prototypes on each call |
| Is it an object of the library? Which one? | `instanceof` of its root class (`LibraryObject`, `ValueSourceRoot`, `TableOrViewRoot`), or of the class of its impl (`vs[impl] instanceof ColumnNode`) | A user's object of the same interface must not pass; a spread or a foreign copy fails clearly |
| Is it a part of a query? Does it write its SQL? | `instanceof QueryPart` / `instanceof SqlPart`, after `sqlPartOf` where the value enters (section 1) | The protocol is a class: a method of the same name on a user's object counts for nothing |
| Is it a select? Which data? | `selectDataOf()`, the only spelling: `instanceof SelectQueryData` of the value or of its `[impl]` | One place decides |
| Which type adapter? Is it our implementation of a public interface? | `instanceof` of the class | A user's subclass counts; a user's mock of the interface doesn't |
| Is it a value of the platform (`Date`, `Uint8Array`, a value of `globalThis.Temporal`)? | `instanceof`, `Array.isArray`, `Buffer.isBuffer`; one helper per family of Temporal values. Where the code tells a value from an object it walks (the operators of a dynamic filter, a group of columns), `Date` and the Temporal values count alike as values | Same realm and the global Temporal are the documented environment |
| Is it our error? | `instanceof TsSqlError` (and its subclasses) | The docs promise it to the user |
| Is it an `Error`? | `instanceof Error` | Node 22, supported, has no `Error.isError` (lint: `no-restricted-properties`) |
| Which error of a driver? | The fields the driver documents (`sqlState`, `code`, `number`, `errno`, `name`); `instanceof` of a driver's class only for classes of the runtime (Bun). One exception: the `TimeoutError` of tarn, the pool of mssql, sets neither a `name` nor a `code`, and its message varies, so it is recognised by the name of its class (`error.constructor.name`); a bundler that minifies the names of the classes breaks it. Another: the `DatabaseError` of pg without a SQLSTATE (a response of the server it can't read) is recognised by `name === 'error'` and a numeric `length`, which pg-protocol sets and pg doesn't document; they are accepted because that error has no documented field that tells it apart, and the `instanceof` of the pg the library imports misses the errors of another copy. A version of pg-protocol that changes them sends that error to `UNKNOWN`, which the synthetic test of the mapper catches | A program can have two copies of a driver |
| Is it an object, not null, that can have properties (a value of a driver or of the user, the options of Temporal)? | The one helper, `isObjectLike` (`objects/plainObjects.ts`): an object or a function, as JavaScript and Temporal count an object; never `typeof v === 'object' && v !== null` | One spelling, which also narrows the type |
| Is it a plain object? | The one helper, `isPlainObject` (`objects/plainObjects.ts`), which accepts `Object.create(null)`: `Object.getPrototypeOf(v) === Object.prototype \|\| === null` | One spelling |

`instanceof` of a data type class appears only where the family bits are computed (once per class) and in the public
`static is`; a class of a data type compared by identity (`unadapted === IntType`) only where the question is that
class and not its family: `valueNeedsTheTextOfItsNumber`, which leaves out a class of the user that extends a data
type of the library on purpose (its `transformValueFromDB` receives the text of the numbers), listed with that reason.
Three checks keep the table true, because an agent imitates the `instanceof` it sees:
`test/runners/general/InstanceofRows.test.ts` by the class the checker resolves, whatever its name or the way it
arrives, in every form (`instanceof`, `x.constructor === IntType`, `Object.getPrototypeOf(x) === IntType.prototype`,
`IntType.prototype.isPrototypeOf(x)` also through `.call` or `.apply`, `x === IntType`, `case IntType:`,
`Object.is(x, IntType)`, `[IntType, …].includes(x)` and `new Set([IntType]).has(x)`), which also fails on a comparison of
any form that answers no row of the table (fix it, or add its row with its reason; `Object` and `Function` answer none);
the lint (`ts-sql-query/one-spelling`), by the name of the class, in the cheap forms (`instanceof`,
`x.constructor === IntType`, `x === IntType`), so the usual ones are seen in the second of `lint`; both read the one
list of the comparisons that stay, the `allow` of the rule in `.oxlintrc.json`; and the ratchet of `AnyAsBaseline`,
which counts the `instanceof` of each module, so a new one is raised with a reason.

```ts
if (isDoubleClass(classOf(valueSource))) { … }       // not: valueSource instanceof DoubleType
```

## 6. Light shapes for the compiler

How the library keeps the work of the TypeScript compiler low, and how to measure it, is in
[`COMPILER.md`](./COMPILER.md). The rules:

1. **A position asks only for what it compares.** A constraint (`<X extends …>`) or a parameter that receives
   something of the library is written with NSource (`[source]`), NType (`[typeName]`, `[operandTypeName]`), the
   optionality and the mark of its role, never with the heavy type: a value source with its data type and its methods,
   the class of a table, a connection, a query expression, the class of a data type. Comparing a type with methods,
   above all with `this`, instantiates those methods on each check.

   ```ts
   column<TYPE extends AnyNullableType>(…)      // not: TYPE extends NullableType<any>
   ```

2. **Create a light shape when** the position would compare a type with methods, when several classes go through the
   same door (a select and a compound select), when the heavy type is invariant in a parameter the position accepts in
   a range (`DB`, the data type of a number), or when the run-time class is hidden from TypeScript. It is generic in
   what must match: the NType of the operand, not the data type; the NSource, not the class.

3. **Name it by its role:**

   | Form | When | Example |
   |---|---|---|
   | `<Heavy>Like<…>` | the light shape of a heavy type, with the parameters that must be compared (as `PromiseLike`) | `ValueSourceLike`, `TableLike`, `ConnectionLike`, `ExecutableSelectQueryLike` |
   | `Any<X>` | only the mark, no parameters | `AnyValueSource`, `AnyTableOrView`, `AnyNullableType` |
   | `<Group>Operand` | an alias of an operand with a fixed NType | `NumberOperand`, `StringOperand`, `LogicalOperand` |

   No `I` prefix. `OperandOfType<NTYPE>` is the operand of any data type with that NType, the one the `<Group>Operand`
   aliases fix. A protocol that classes implement is not a light shape and has a plain name (`QueryPart`). One light
   shape per heavy type: one that is only extended without adding anything is merged into it, and an empty interface that
   only extends another is an alias of it.

4. **It must pay, measured.** Before creating, removing or reshaping one, measure `src`, one `newest` cell and one
   `types.negative` cell before and after (types, instantiations, memory), with no `@ts-expect-error` that stops
   failing; the tool and the figures to read are in [`COMPILER.md`](./COMPILER.md). It stays if it saves measurable
   work or if variance, a common face or the hidden class needs it; otherwise it goes. None is kept just in case:
   adding one where it is needed is cheap.

5. **The document of its folder says what it lightens and why** (as "The gates" of
   [`typeSystem/README.md`](./typeSystem/README.md#the-gates-what-a-position-accepts)).

6. **`any` is a wildcard, never the type of a value; a cast lives in a named bridge.** A value of type `any` or a cast
   turns the compiler off where nobody sees it, and the next agent copies it (the broken window). The rules
   (`test/lib/lint/README.md`), each with a closed list by file and function and the reason of each entry:
   - `ts-sql-query/any-only-as-wildcard`: `any` only as the argument of a type that doesn't give it back as the type of
     a value (`ValueSource<any, …>`: any instantiation; not a container, `any[]`, `Promise<any>`, also in an `extends`,
     nor `Readonly<any>`, `NonNullable<any>` or an alias that is its parameter, `type Id<T> = T`), the branch of a
     conditional that detects any, a pattern (what a conditional compares with, the constraint of a type parameter of a
     type; not of a function or a class, whose values it types) or a hole of a template; never the type of a variable,
     a parameter, a return, a field or an element, which is a cast nobody sees. An alias imported from another module
     is seen with the checker (`test/runners/general/AnyWildcards.test.ts`).
   - `ts-sql-query/casts-only-in-bridges`: every `as` but `as const` and `as unknown` (which gives up the type: the
     cast is the `as` after it), and every implementation of overloads that gives back its parameter as it is (in any
     `return` of its body), only in a named bridge (`nodeOf`, `asPublicValueSource`, `startedIn`…), so the crossings
     between a public type and its run-time object are few and named; a downcast to a class of the library asks with
     `instanceof` instead. A read on the code of each query with its constant key (§4.3) is a bridge of its own,
     listed. The list of the bridges, with the reason of each cast that stays, is the one of the rule in
     `.oxlintrc.json`. `as never` is reported even in a bridge: `never` is assignable to every type, the cast of `as any` under
     another name.
   - `ts-sql-query/never-only-as-empty`: `never` is the empty type, never a way to silence the compiler: a parameter
     `never` only as the rest of the top type of a function or a constructor within a constraint, a conditional or an
     alias (`(...args: never) => unknown`, [`COMPILER.md`](./COMPILER.md)) or in a signature that gives `never`. `as N`
     of an alias of never is reported as `as never`.
   - `ts-sql-query/overload-implementation-unknown`: the implementation of overloads takes and gives `unknown`, which
     makes its body checked ([`COMPILER.md`](./COMPILER.md#less-branching)).
   - `test/runners/general/WildcardAliases.test.ts`: a wildcard with an alias is written with it (`LogicalOperand`,
     `AnyType`), one name the errors show and a search finds; it finds the aliases in `src/` and the type of each one
     by its symbol, however it arrives.
   - `test/runners/general/OverrideParameters.test.ts`: an override declares the parameters of its base; TypeScript
     accepts a narrower one or `any` (methods are bivariant), a cast nobody sees.
   - With types (`lint:types`): `no-unsafe-*` (no `any` that flows on) in the whole library; and `no-explicit-any` (no `any` at all) in `objects/`, `sqlBuilders/`, `sqlDataTypes/`, `typeAdapters/` and `values/`.
   - The ratchet `test/runners/general/AnyAsBaseline.test.ts` counts, by module, the `any`, the `instanceof`, the
     type predicates (`x is T`, `asserts x`: what a function says of its value, unchecked) and the calls to a generic
     bridge (a type parameter only in the return type: the caller chooses what it gets); a line only goes down, or up
     with `--raise` and a reason in the commit. The casts are counted once, by `casts-only-in-bridges`, per function.

7. **The JSDoc of an overloaded member goes on each signature.** When the type of a member is a literal with several
   call signatures (`{ (a): X; (b): Y }`), the hover of a call shows the JSDoc of the signature it resolves to, and the
   one of the property is lost. Check it with `bun test/lib/signatureDoc.ts <file>:<line>:<column>` (the signature the
   call resolves to and its JSDoc, from the checker), not by reading.

## 7. Where each thing lives

1. **The root of `src/` has no `.ts`:** only `README.md`, `GROWING.md`, `CONVENTIONS.md` and `COMPILER.md`. What is
   public is said by `src/exports/`, not by where a file is.

2. **One folder per concept, with a README that has its table "The files".** No `utils/`, `internal/`, `helpers/` nor
   `common/`. A file that fits no concept asks for a new one, with its README and its place in the order (rule 7).

3. **A public type lives with its implementation,** in the folder of its concept: `QueryContext` with
   `QueryContextImpl` in `queryRunners/`, `Table` with `TableOrViewRoot` in `tables/`. The exception is where the
   order of the layers forbids it, and the README of the folder says so (the context of the type adapters is built by
   the SQL builder, so its implementation lives in `sqlBuilders/`).

4. **What belongs to one database lives in `<layer>/<db>/`, inside the layer that uses it.** The layers with something
   of a database are `connections/`, `sqlBuilders/` and `queryRunners/`; the folders are `postgreSql`, `mySqlMariaDB`,
   `sqlServer`, `oracle` and `sqlite`. A piece goes in the layer that uses it, and in the lowest one if several do.
   What serves several databases goes at the root of the layer. The file carries the name of its database. MariaDB and
   MySQL share `mySqlMariaDB/`: what serves both carries both names (`mySqlMariaDB…`), and what serves only one, in the
   same folder, the name of that one (`mySql…` or `mariaDB…`).

   ```
   queryRunners/postgreSql/postgreSqlParamTypes.ts    sqlBuilders/oracle/oracleReservedWords.ts
   ```

5. **The name of a file says what it has:** PascalCase when it has a main class or the public type of the same name,
   camelCase for a module of functions or types. Whoever looks for a name finds its file without opening others.

   ```
   tables/TableOrViewRoot.ts    typeSystem/familyQuestions.ts    (not: extras/utils.ts)
   ```

6. **Folders of types only:** `vocabulary/`, `complexProjections/` and `expressions/`. They hold no values and are
   imported with `import type`.

7. **The order of the layers,** from the bottom up, with what lives in each folder, is the table of
   [`src/README.md`](./README.md#the-layers).

   `undistributed/` is imported by nobody in `src/`. **An import of a value goes only down or within its level.**
   **Two folders of the same level never import each other, directly or through a third folder of the level**, with
   an import of a value or of a type: within a level the folders have an order too, and a cycle between them is solved
   by moving the concept that both need down a level (precedent: `objects/plainObjects.ts`, which the errors and the
   values both ask). The exception are three pairs of level 3, coupled on purpose: `nodes/` and `typeSystem/` (a
   value source is its data type plus its node), `nodes/` and `tables/` (a column is a node, and a node knows the
   table or view of its columns), `tables/` and `typeSystem/` (a column is created with its data type, and a value
   source knows the table or view it belongs to); any other cycle in that level is solved like the others. **An
   import of a type goes up only to a contract:** a folder of types only, a module of public types (what
   `src/exports/` re-exports), or the contract of the SQL builder (`sqlBuilders/SqlBuilder.ts`,
   `sqlBuilders/SqlBuildContext.ts`), through which the model writes itself.

8. **Nobody re-exports** outside `src/exports/` and `src/undistributed/testing/`: import from the module that
   declares. Each import then says where the name lives, and the order of the layers is checked on the real
   dependency.

   `src/exports/v1/` only re-exports from the paths of version 2, but for a name version 2 dropped or changed that can go
   on working without contradicting it, defined in the file of its path of version 1 so the user moves step by step:
   `DynamicCondition`, whose columns version 1 declared with tuples (`['customInt', T]`). What can't go on working is
   dropped and listed in `migrating-from-v1.md`: the readers of the query runner of version 1 read the params, which no
   longer carry the context of the query.

9. **Moving a file is a commit of its own,** with `git mv` and the import paths, nothing else, so the history follows
   it. It updates the README of the folder it leaves and of the one it reaches, the map of
   [`src/README.md`](./README.md) and the `__UNSUPPORTED__` paths the documentation cites.

10. **A test checks it** (`test/runners/general/FolderLayers.test.ts`, reading the imports as `ModuleLoadOrder.test.ts`
    does): an import of a value going up, an import of a type going up to something that isn't a contract, a `.ts` at
    the root of `src/`, a re-export outside the two allowed folders, a cycle between the folders of a level but the
    coupled pairs of level 3. An import that goes up and stays, and a coupled pair, is an exception listed in the test
    with its reason, and the test fails when the exception is no longer needed. A rule nobody checks gets lost.

The linter (`bun run lint`, and `bun run lint:types` for the rules with types) checks the mechanical rules of this
file and of `CLAUDE.md`, with the exceptions in `.oxlintrc.json`; what each rule checks is in
[`test/lib/lint/README.md`](../test/lib/lint/README.md).

## 8. One copy of the package per program

Two copies of ts-sql-query in the same program (two versions, or the same version installed twice) are not supported.

**Why:** the library recognises its objects by their class (sections 1 and 5), its marks are symbols created by each
copy (section 4), and each copy fills its own registry of data types and computes its family bits with its own base
classes. Two copies can't cooperate whatever the check; the only ways to cross them, `Symbol.for` or reading
properties, would get further into a state that half works.

**What follows:** an object of another copy is not `instanceof` our classes, so it goes to the database as a value,
like any value of the user: it usually fails when it is converted (`INVALID_VALUE_TO_SEND_TO_DATABASE`), and with a
data type of the user without validation it is sent as it is. For TypeScript the two copies don't fit either: their
`unique symbol` marks and their classes with `private` members are different types. Don't add code to make two
copies work together. This is about the package itself: a driver can be installed twice, which is why the error of a
driver is recognised by its fields (section 5).
