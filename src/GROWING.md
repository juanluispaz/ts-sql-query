# Growing the library

Two checklists, end to end: adding a database, and adding an operation or a method. Each step says where the change
goes, the rule that applies there and how it is checked, and links to the document of the folder that explains it:
this file doesn't repeat those documents. Read [`CLAUDE.md`](../CLAUDE.md) (the rules) and the [README of
`src/`](./README.md) (the map, and the path of a query) first.

The steps are in the order the work goes: each one compiles against the ones before it. One heavy job at a time
([`CLAUDE.md`](../CLAUDE.md#commands)): `tsc`, the whole matrix, the audit and docker never run together.

## Adding a database

### Before starting: its names

A database has one name per world, and each folder uses its own spelling. Pick them all before the first file:

| Where | PostgreSQL | MariaDB and MySQL | SQL Server | The new one |
|---|---|---|---|---|
| The type of the database (`NDBType`, `DatabaseType`), the folders of the database in each layer (`src/connections/<db>/`, `src/sqlBuilders/<db>/`, `src/queryRunners/<db>/`) | `postgreSql` | `mariaDB`, `mySql`; the folders `mySqlMariaDB` | `sqlServer` | camelCase |
| The name the user reads in a compile error (`DatabaseNames` of [`vocabulary/compileErrors.ts`](./vocabulary/compileErrors.ts)) and in the docs tabs | `PostgreSQL` | `MariaDB`, `MySQL` | `SQL Server` | as the vendor writes it |
| The public path (`ts-sql-query/<db>`, `src/exports/v2/<db>.ts`), `docs/databases/<db>/`, the language of the SQL blocks of the docs | `postgresql` | `mariadb`, `mysql` | `sqlserver` | lower case |
| The test matrix (`test/db/<db>/`), `test/runners/<db>/`, `test/environments/<db>/`, the coords of the CLI | `postgres` | `mariadb`, `mysql` | `sqlserver` | lower case |

Two databases that share a dialect (MariaDB and MySQL) share a SQL builder base and the folder of the database in each
layer, named with both (`mySqlMariaDB…`); what serves only one carries its own name
([`CONVENTIONS.md` §7](./CONVENTIONS.md#7-where-each-thing-lives)).

### 1. The type of the database

- **Where.** `NDBType` in [`vocabulary/sourceName.ts`](./vocabulary/sourceName.ts) (for TypeScript: the first segment of every
  `NSource`), `DatabaseType` in [`queryRunners/QueryRunner.ts`](./queryRunners/QueryRunner.ts) (public: what
  `useDatabase` receives), `DatabaseNames` in [`vocabulary/compileErrors.ts`](./vocabulary/compileErrors.ts). The three list the
  same keys.
- **The lists of each member.** A member that only some databases offer is a conditional on `OfDB<…>`
  ([expressions, "Per database: `OfDB`"](./expressions/README.md#per-database-ofdb)), in `src/expressions/*.ts`,
  [`Table.ts`](./tables/Table.ts) and [`Values.ts`](./tables/Values.ts). Each list is a decision for the new database, and the text
  of its `NotOnThisDatabase` message names the databases that have it (`'MariaDB, MySQL, PostgreSQL and SQLite'`):
  both change together.
- **Rule.** A list is a fact about the engine: offer a member only where the SQL builder writes it and the engine
  accepts it ("what compiles is a valid query").
- **Checked by.** `bun run validate`: the tables typed `{ [db in DatabaseType]: … }` (the isolation levels) fail to
  compile without the new key. `databaseParamBinding` of [`queryRunners/queryRunnerParams.ts`](./queryRunners/queryRunnerParams.ts)
  is a `switch` the compiler doesn't force: without its case it throws `UNSUPPORTED_DATABASE`. The lists are checked by
  the `types.negative/dialect-surface.test.ts` cell of the database (step 7), with the exact message.

### 2. The connection

- **Where.** `src/connections/<db>/<Db>Connection.ts`, extending `AbstractConnection`, and declaring `sequence` when the
  database has sequences. Its constructor takes the query runner and a SQL builder (a new one of its
  dialect by default), calls `super`, then `queryRunner.useDatabase('<db>')`, which throws when the runner doesn't serve
  that database. The options are protected fields with their JSDoc (`compatibilityVersion` with the breakpoints of the
  database), the members only some databases offer are declared on it with bodies in
  [`connectionMembers.ts`](./connections/connectionMembers.ts), the overloads of `isolationLevel` say the levels it
  delivers, and `sqlDataTypeFrom` / `buildNativeSqlDataTypeOf` read and write the names of its types.
- **Rules.** A member the database doesn't offer is absent, not narrowed; the options are read when used, never copied
  in a constructor; the connection owns the semantics of the values (`transformValueToDB`, `transformValueFromDB`) and
  hands the form the SQL it writes depends on. See [connections, "Extending"](./connections/README.md#extending).
- **Checked by.** The `config.*`, `transaction.*` and `marshalling.*` files of the cells (step 7),
  `types.negative/dialect-surface.test.ts`, and `test/runners/<db>/SqlDataTypeCatalog.test.ts` (the native names of
  the types against the catalogue of the engine).

The names of the SQL data types are read and written in the connection; only MariaDB and MySQL, which share them, have
them in a module of their own, `connections/mySqlMariaDB/mySqlMariaDBSqlDataTypes.ts`
([connections, "The files"](./connections/README.md#the-files)). What only the connection uses goes in its folder
(`connections/oracle/oracleSqlMacros.ts`).

### 3. The SQL builder

- **Where.** `src/sqlBuilders/<db>/<Db>SqlBuilder.ts`, extending `AbstractSqlBuilder` (or
  `AbstractMySqlMariaDBSqlBuilder` for a sibling of those two), with its mark `declare [database]: '<db>'` (the mark of `vocabulary/marks.ts`), which makes it a
  type of its own so that a connection doesn't accept the builder of another database. It overrides the hooks where
  the dialect differs: identifiers and reserved words, booleans, limit and offset, the grouping of compound selects,
  `with`, sequences, returning, on conflict, the aggregated arrays, the operations whose SQL differs. In the same
  folder:
  - `<db>ReservedWords.ts`, built with `reservedWordsOf`, read by `isReservedKeyword` of the SQL builder. Measure the
    list on the engines, as the header of [`mariaDBReservedWords.ts`](./sqlBuilders/mySqlMariaDB/mariaDBReservedWords.ts)
    says it was done: each word written unquoted in every position the library writes a name. No test checks a list
    word by word: the matrix and `test/runners/general/QuotedIdentifiers.test.ts` reach it only through the queries;
  - `<db>OperationsThatNeedParenthesis.ts`, spread from the base list of
    [`operationsThatNeedParenthesis.ts`](./sqlBuilders/operationsThatNeedParenthesis.ts), returned by
    `parenthesisedOperations` of the SQL builder.
- **Rules.** A difference goes through a hook, never through a test of the class or the name of the database in the
  base; a yes/no of the database is a `support…` method, a per-query decision a `needs…`, a state of the construction
  a field of `SqlBuildContext` saved and restored. A version difference is one comparison with `compatibilityVersion`
  inside the hook. See [sqlBuilders, "The hooks, by topic"](./sqlBuilders/README.md#the-hooks-by-topic),
  ["Constants of a dialect, marks and state"](./sqlBuilders/README.md#constants-of-a-dialect-marks-and-state) and
  ["Extending it"](./sqlBuilders/README.md#extending-it), and the invariants there (params in the order of the text,
  same rows everywhere, one statement).
- **Checked by.** The SQL snapshots of every cell of the database (mock), and the same cells against the engine,
  oldest and newest version (step 7).

### 4. The query runners and the error mappers

- **Where.** `src/queryRunners/<db>/` ([queryRunners, "The folders"](./queryRunners/README.md#the-folders)):
  - `<db>ParamTypes.ts`: the placeholder, the cast in it, the checks of a value, and the params given to the driver at
    execution, on a copy ([CONTRACT §2.2](./queryRunners/CONTRACT.md#22-addparam-placeholder-cast-checks)); and in the
    root of the layer, its case in `databaseParamBinding` and its row in the table of
    [`transactionIsolationLevel.ts`](./queryRunners/transactionIsolationLevel.ts) (the same levels as the overloads of
    `isolationLevel` of its connection);
  - the zone of the session, when the database has one the driver sets (`postgreSqlSessionTimeZone.ts`,
    `oracleSessionTimeZone.ts`): what is supported is [CONTRACT §7.3](./queryRunners/CONTRACT.md#73-the-zones-of-a-setup-and-what-is-supported);
  - one runner per driver over the base that fits how the driver works, its entry in `queryRunnerParamBindings` and
    `queryRunnerDatabases` ([`queryRunners/queryRunnerParams.ts`](./queryRunners/queryRunnerParams.ts)), its name in
    `QueryRunnerName` of [`MockQueryRunner.ts`](./queryRunners/MockQueryRunner.ts), and its `addParam` calling the
    binding;
  - `errorMappers/`: the engine mapper (an error of the engine, already read, to a reason), the catalogue of its
    codes, and one mapper per driver over the engine one.
- **Rules.** The checklist of [CONTRACT §6](./queryRunners/CONTRACT.md#6-adding-or-changing-a-query-runner--checklist),
  and the rows of the new database in the tables of the contract (§2 sending, §3 reading, §5 the driver object, §7
  the dates and times). The golden rule: no query of its own, not to read a state nor after an error
  ([queryRunners, "The golden rule"](./queryRunners/README.md#the-golden-rule)); what can't be read from what the driver
  gives is left `undefined` (`isTransactionOpenInTheDatabase`) and documented. Only the constructor and the config of
  a runner are the user's: its other members are the library's
  ([queryRunners, "What is public"](./queryRunners/README.md#what-is-public)). See
  [queryRunners, "Extending it"](./queryRunners/README.md#extending-it) and ["The errors"](./queryRunners/README.md#the-errors).
- **Checked by.** The mock cells: `MockQueryRunner` calls the same binding, so the SQL and the params of every mock
  test come from `<db>ParamTypes.ts`. `test/runners/<db>/<Runner>.test.ts` against the engine, over `describeRunnerContract`
  ([`test/RUNNER_TESTS.md`](../test/RUNNER_TESTS.md#adding-a-runner)), with the dialect of the database in
  `test/runners/lib/dialects.ts`; the error mappers three ways (`error.*`, `raised.*` against the tables of
  `docs/databases/<db>/errors.md`, and `runners/general/mappers/*.synthetic.test.ts`); `test/environments/<db>/`
  ([`test/ENVIRONMENT_TESTS.md`](../test/ENVIRONMENT_TESTS.md)); `bun run coverage:runners` and
  `bun run coverage:mappers`.

### 5. The public paths

- **Where.** `src/exports/v2/<db>.ts` re-exports the connection (and what is specific to the database);
  `src/exports/v2/<db>/<driver>.ts` the runners of each driver with their configs; each path has its entry in the
  `exports` map of `package.json`. A driver that serves two databases is exported under both. Nothing goes to
  `src/exports/v1/`: version 1 gets no new name.
- **Rule.** Each name in one path of version 2, with an explicit list (`export { A, type B }`), never `export *`
  ([`CLAUDE.md`](../CLAUDE.md#when-adding-or-changing-public-behavior), point 4).
- **Checked by.** `test/runners/general/PackageExports.test.ts` (the files and the map match, no name in two paths,
  every import of the docs exists), and `bun run build`.

### 6. The documentation

- **Where.** `docs/databases/<db>/`: `index.md` (the connection, the compatibility versions and their breakpoints, what
  the database offers and what it doesn't), `query-runners/<driver>.md` for each runner (its "Connection requirements":
  what the runner can't check), `errors.md` (the table of each reason), `functions.md` and `functions/tsq-functions.sql`
  when the library writes functions of its own on it (`libraryFunctions`). Then the row of the database in
  `docs/databases/index.md`, its pages in the `nav` of `mkdocs.yml`, the lists of the databases in `README.md` and
  `docs/index.md`, and the tables per database of the other pages (the availability tables, such as the one of
  `docs/queries/compound-select.md`).
- **The tabs of every page.** The per-database tabs are synced across the site with fixed labels in a fixed order
  ([`CLAUDE.md`](../CLAUDE.md#writing-and-validating-documentation)): a new database is a new tab on every page that
  has them, and a change of that rule, which is the maintainer's.
- **The tooling of the docs.** The template of its doc-code blocks, `test/templates/doc-code/newest/documentation/<db>.ts`
  ([`test/DOC_CODE_EXTRACTOR.md`](../test/DOC_CODE_EXTRACTOR.md)); its language in `DIALECT_LANGS` and in the map of the
  tab labels of `test/lib/docCodeExtractor/docCodeExtractor.ts`; its row in `test/lib/authoring/docSqlTabs.ts`
  (`docs:sql-tabs`); its entry in `DATABASES` of [`scripts/llms.py`](../scripts/llms.py), whose areas take
  `databases/*/…` by pattern (a page that matches no area stops the build).
- **Checked by.** `bun run codegen:doc-code`, `bun run docs:check` (strict build: links, anchors, nav), and
  `python3 scripts/llms.py --update-agents`.

### 7. The cells of the test matrix

- **Where.** [`test/NEW_DATABASE.md`](../test/NEW_DATABASE.md#adding-a-database) is the tutorial: `test/db/<db>/domain/`
  (connection, schema, seed, reset), `runners.ts`, `types.negative/`, one folder per compatibility version with one
  cell per connector, the test set copied from a sibling cell, the triage against
  [`test/EXTERNAL_CAVEATS.md`](../test/EXTERNAL_CAVEATS.md).
- **The tools that name each database**, besides what that tutorial lists:

  | File | What it has of each database |
  |---|---|
  | [`scripts/validate-tests.sh`](../scripts/validate-tests.sh) | `databases`, the list the per-connector typecheck walks |
  | `test/lib/authoring/testFile.ts` | `REFERENCE_CELLS`, the reference cell `tests:propagate seed` and `tests:mark` start from |
  | `test/runners/lib/dialects.ts`, `test/runners/lib/documentedMappings.ts` | the dialect of the runner tests, and the folder of its docs |
  | [`scripts/_test-common.sh`](../scripts/_test-common.sh) | `WASM_CONNECTOR_NAMES` / `NATIVE_CONNECTOR_NAMES` for an embedded connector, and `SHARD2_CONNECTOR_NAMES` / `SHARD3_CONNECTOR_NAMES` (a connector in none goes to shard 4) |
  | `scripts/tests.sh`, `scripts/codegen-doc-code.sh` | the databases named in their `--help` |

- **Rules.** The symmetry rule: the same files and test names in every cell, a test that doesn't apply kept with its
  full body and its marker ([`test/DESIGN.md`](../test/DESIGN.md#symmetry-rule)); an engine limit gets its entry in
  [`test/ENGINE_SUPPORT.md`](../test/ENGINE_SUPPORT.md) and its `NOT-SUPPORTED` marker, a gap of the library its
  `TODO[LIMITATION]` ([`test/LIMITATIONS.md`](../test/LIMITATIONS.md)).
- **Checked by.** `bun run tests:audit` (symmetry), `bun run validate:tests` (every connector), `bun run tests <db>`
  (mock), then the cells against the engine, one version at a time (`--docker --docker-version closest`, `--wasm` for an
  engine in WebAssembly).

### 8. The docker images

- **Where.** [`test/lib/dockerImages.ts`](../test/lib/dockerImages.ts): `ENGINE_IMAGES[<db>]`, the `newest` image and one
  per version folder, a hand-kept map ([`test/ENGINE_LIFECYCLE.md`](../test/ENGINE_LIFECYCLE.md#adding-a-version-tier--the-maintenance-step));
  `ENGINE_MEMORY_GIB` of [`test/lib/dockerPreflight.ts`](../test/lib/dockerPreflight.ts), its footprint; the prefix of
  a new image repository in [`scripts/tests-stop-containers.sh`](../scripts/tests-stop-containers.sh). The reuse of a
  container (the hash of the schema, the lock that serialises its reset, the database of each worker) is written in
  `test/db/<db>/runners.ts` with the helpers of `test/lib/containerLifecycle.ts`, as the tutorial says.
- **Rule.** An image is a deliberate choice per folder, never computed; a folder without an image fails loud.
- **Checked by.** `bun run tests <db> --docker --list-cells-with-mode real`, and a run with `--validation-summary real`
  that shows its cells ran against the engine.

### 9. CI

- **Where.** [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (and the same steps in `release.yml`) names no
  database: it runs `validate:tests`, which walks `databases` of `validate-tests.sh`; `tests:audit`; and the four
  shards of the mocked matrix, whose partition is `shard_paths` of `_test-common.sh`. CI runs no docker: the cells of
  a database in a container run there against the mock.
- **Rule.** Each shard fits the 16 GB runner: a database adds its cells to shard 4 (or to the shard of its embedded
  connectors); when a shard grows past that, move connectors between the lists.
- **Checked by.** `bun run tests --shard <n>` locally, measuring the peak of memory, and the CI run.

### 10. The changelog

The new database and its paths go to [`docs/about/changelog/v2.md`](../docs/about/changelog/v2.md), from the user's
side ([`CLAUDE.md`](../CLAUDE.md#when-adding-or-changing-public-behavior), point 5).

## Adding an operation or a method

First what it is, because each one starts in another folder:

| It is | Example | Starts in |
|---|---|---|
| An operation of a value source | `abs()`, `concat(x)`, `equalsIfValue(x)` | the class of its data type ([`typeSystem/`](./typeSystem/README.md)) |
| A method of a statement | `limitIfValue(n)`, `onConflictOn(...)`, a new clause | the interfaces of [`expressions/`](./expressions/README.md) |
| A member of the connection | `stringConcatDistinct`, an aggregate, an option | [`connections/`](./connections/README.md#extending) |
| A data type, or a family of them | `DurationType`, `ScaledBigIntsType` | [typeSystem, "Adding a data type"](./typeSystem/README.md#adding-a-data-type) |

Before writing, check that it doesn't exist already, under another name or overload: `bun run tests:where-is --search
<name> --declared full` ([`test/CODE_SEARCH.md`](../test/CODE_SEARCH.md)). The rules of [`CLAUDE.md`](../CLAUDE.md)
decide the design: what compiles is a valid query; never throw to pre-empt an error of the database; the cleanest SQL
on each database; the same rows everywhere; a Temporal operation follows Temporal's model with all its options. Besides:

- **What the library adds is complete**: every database, all its connectors, every capability of the feature, with
  methods added to the query runners if needed. No "one database first, the rest later": a partial tool makes the user
  work around it.
- **A database that lacks it is no reason to leave a feature out**: offer it where the engine has it, with `OfDB` and
  `NotOnThisDatabase`. Each database gets what it can have, not the part common to all.
- **The shape of a new method.** A variant is a method, not an options object. Its name follows the words and the order
  of the SQL it writes (`leftJoin`, `unionAll`), and starts with the name of its base method (`contains`,
  `containsIfValue`, `containsInsensitive`), so autocompletion shows it.
- **The database is the user's.** A feature builds on it (mapped tables, typed columns, foreign keys, the library's own
  queries) and prescribes no way of designing it: where several are common, it offers strategies in the configuration.
  It doesn't copy tools that keep data in a world of their own.
- **Before removing an API, find which need it served**, and keep a simple way to meet it. Precedent: `of` of the
  families, the inline way to make a type used in one column; without it a class and a registration would be needed for
  each.

### An operation of a value source

1. **The method, in the class of its data type.** In the class that every data type that has it extends (a family:
   `AdditiveType`, `StringsType`, …), declared with the types relative to `this` (`ValueSource<SourceOf<this>,
   DataTypeOf<this>, OptionalityOf<this>>`), its result the data type the run time gives, and its JSDoc on every
   signature (the hover shows the one of the overload it resolves to). Its `*IfValue` form when it is a comparison or an
   operation that can disappear without a value; its name in `exposeFilterOperations` of the class when a dynamic
   filter offers it. See [typeSystem, "The classes"](./typeSystem/README.md#the-classes) and
   ["The operations that disappear without a value"](./typeSystem/README.md#the-operations-that-disappear-without-a-value-ifvalue).
   - Checked by `test/runners/general/DataTypeOperations.test.ts`: `assertType<Exact<…>>` on the result of a call, and
     `@ts-expect-error` for each operand rejected; `bun run validate:tests runners`. Each rejected form also goes, with
     a positive control before it and a comment that says the rule, to `test/db/<db>/types.negative/expressions.test.ts`
     of the six databases (the same lines in each); `bun run validate:tests '*/types.negative'`.
2. **Its body, with the nodes.** The body creates the result with a function of [`nodes/`](./nodes/README.md): an
   operation of the receiver (`operation0`, `operation1`); of two operands, `newSqlOperation2ValueSource` of
   [`nodes/operations.ts`](./nodes/operations.ts), with the optionality of the three from `getOptionalType3` of
   [`nodes/operands.ts`](./nodes/operands.ts) (`replaceAll`, `substr`); of a list; and the `*IfValue` forms of
   [`nodes/ifValue.ts`](./nodes/ifValue.ts): `newSqlOperation1ValueSourceIfValueOrNoop` /
   `newSqlOperationInValueSourceIfValueOrNoop` for a condition that disappears (`equalsIfValue`, `inIfValue`),
   `newSqlOperation1ValueSourceIfValueOrIgnore` / `newSqlOperation2ValueSourceIfValueOrIgnore` for an operation that
   gives its receiver unchanged without a value (`concatIfValue`, `replaceAllIfValue`). The class of the result decides
   its type adapter
   ([nodes, "How a method of a data type creates its result"](./nodes/README.md#how-a-method-of-a-data-type-creates-its-result)).
   A new kind of node only when none of them says how it is written or what it reaches
   ([nodes, "Adding a kind of node"](./nodes/README.md#adding-a-kind-of-node)).
   - Checked by `test/runners/general/AdapterPropagation.test.ts` (what the result keeps of the type adapter of its
     column) and, for a new node, the matrix: an optional join used only by it, a `with` inside it, an aggregate inside it.
3. **Its SQL.** The method in its group of `SqlOperation` ([`sqlBuilders/SqlBuilder.ts`](./sqlBuilders/SqlBuilder.ts)),
   the standard SQL in `AbstractSqlBuilder`, and an override only in the dialects that write it otherwise (`abs` of
   SQLite calls a function of the library for an exact decimal); its operands with `appendSqlParenthesis` /
   `appendValueParenthesis`, and its entry in the lists of `parenthesisedOperations` when its SQL is an
   operator. A version difference is a comparison with `compatibilityVersion` in the override; an emulation that needs
   a function of the library goes behind `libraryFunctions`. See [sqlBuilders, "Extending it"](./sqlBuilders/README.md#extending-it).
   - **Finding the base method and every override.** `AbstractSqlBuilder` is five files, a chain of classes
     by topic ([sqlBuilders, "The chain of the base"](./sqlBuilders/README.md#the-chain-of-the-base)), and
     the overrides are spread through the builders of the dialects: `bun run tests:where-is --search <hook> --declared
     full` (`replaceAll`, `concat`, …) lists the declaration in `SqlBuilder.ts`, the base and each override, file and
     line ([`test/CODE_SEARCH.md`](../test/CODE_SEARCH.md)).
   - **A text operation** follows the rule of the empty text: an empty text known when the query is built (`''`, a
     constant `''`) is written as what it means, the result JavaScript gives, whatever `allowEmptyString` says
     ([sqlBuilders, "An empty text as an operand"](./sqlBuilders/OPERATIONS.md#an-empty-text-as-an-operand)).
   - **The functions of the library.** On MariaDB, MySQL, Oracle, PostgreSQL and SQL Server a function the library
     writes is SQL in `docs/databases/<db>/functions/*.sql` (`tsq-functions.sql`, and the uuid ones apart), which the
     user installs, listed in `docs/databases/<db>/functions.md`. On SQLite it is JavaScript in
     [`queryRunners/sqlite/functions/sqliteFunctions.ts`](./queryRunners/sqlite/functions/sqliteFunctions.ts) (with `sqliteDecimalFunctions.ts`,
     `sqliteTemporalFunctions.ts`, `sqliteUuidFunctions.ts` next to it), which the `registerSqliteFunctions` of each
     runner of an embedded driver registers on its database; it is listed in `docs/databases/sqlite/functions.md` and
     tested in `test/runners/sqlite/` (`RegisterSqliteFunctions.test.ts`, `SqliteCiReplace.test.ts`, …).
   - Checked by the snapshots of each database, and the rows on each engine, oldest and newest version.
4. **The conversion of its values**, only when a value of a new kind reaches the database or comes back: the arm of
   its family in `transformValueToDB` / `transformValueFromDB` of the connection and its rows in
   [CONTRACT §2.1 and §3.3](./queryRunners/CONTRACT.md#21-what-the-connection-hands-to-the-runner-transformvaluetodb).

### A method of a statement

1. **The interfaces.** The member in the interface of each state that offers it, with `Gate` (select) or the state
   parameters (update, delete), or in the interfaces of the states of the insert; a `CompileError` message where it
   can't be called, an `OfDB<…>` conditional and a `NotOnThisDatabase` message where a database lacks
   it. Each conditional keeps its `any` branch, or the class stops implementing the interface. See
   [expressions, "Extending"](./expressions/README.md#extending) and its invariants.
2. **The class.** The method in the query builder, starting with `derive()` of its data and replacing (never changing
   in place) the value it changes. A new field goes in the copy constructor of the data at the place the class creates
   it, read by the SQL builder by its plain name, and in the walks of the data (`generateWiths`, `isAllowed`,
   `contains`) when it can carry a value source. See [queryBuilders, "Extending"](./queryBuilders/README.md#extending).
   - Checked by `test/runners/general/QueryBuilderCopies.test.ts` (the fields of a copy, in order) and the benchmark,
     `bun run bench`, before and after ([`test/bench/README.md`](../test/bench/README.md)).
3. **Its SQL.** The SQL builder reads the field; a dialect difference is a hook, a state of the construction a field of
   `SqlBuildContext` ([sqlBuilders, "`SqlBuildContext`"](./sqlBuilders/README.md#sqlbuildcontext-the-state-of-one-construction)).
4. **What must not compile.** Each rejected form, with its message, in the `types.negative` cells of each database
   (`select-construction`, `insert`, `dialect-surface`, …), next to a positive control
   ([`test/WRITING_TESTS.md`](../test/WRITING_TESTS.md#negative-type-tests)).

### Then, for both

1. **The documentation.** The page that explains it (`docs/queries/` for the usual scenario, `docs/dynamic/` for what
   is dynamic), with its SQL and its parameters in the tab of each database; its line in the API pages
   (`docs/api/value-expressions.md`, `docs/api/select.md`, …) and in `docs/keywords/functions-operators.md` when it
   writes a function or an operator of SQL. The page may also be a page of configuration, when an option of the
   connection governs what it does (`allowEmptyString` in `docs/configuration/connection.md`, the collations and
   `libraryFunctions` in `docs/configuration/collations.md` for the insensitive operations). An `*IfValue` form also
   goes in the table "Everything on offer" of `docs/dynamic/building-blocks.md` and in "All the IfValue methods" of
   `docs/queries/dynamic-queries.md`. Each new block of code has its test in
   `test/db/postgres/newest/pg/docs.<page>.test.ts` between `// doc-start` and `// doc-end`; `bun run codegen:doc-code`
   compiles every block, and `bun run docs:sql-tabs` writes the SQL tabs. See
   [`CLAUDE.md`](../CLAUDE.md#writing-and-validating-documentation).
2. **The tests of the matrix.** First find the file of its topic: `bun run tests postgres/newest/pg --list-files`
   lists the files of the cell, `--list-tests` the names of their tests, and `bun run tests:where-is --search <method>
   --tests detail` the tests that already call a near method ([`test/CLI.md`](../test/CLI.md#listing-cells-or-tests-without-running));
   a text operation goes in `select.string-ops*.test.ts` (`select.string-ops.empty-text-operand.test.ts` for the empty
   text), an insensitive one also in `select.collation.test.ts`. Write them in the reference cell, `postgres/newest/pg`,
   asserting the rows on a real engine, not only the SQL. Then `bun run tests:propagate seed <file>` to the reference cell of each database, adapt
   and bake each one, and `bun run tests:propagate all <file>` to every other cell (the `-sync` cells get `sync(…)` in
   place of `await`). Read the diff of the declarations it carries: a mock run passes over a declaration that changed by
   mistake. A test that doesn't apply keeps its body inside `/* */` with its marker (`NOT-APPLICABLE`, `NOT-SUPPORTED`,
   `TODO[LIMITATION]`, `TODO[BUG]`): [`test/COVERAGE_RUNBOOK.md`, "Propagation"](../test/COVERAGE_RUNBOOK.md#propagation).
3. **The gates, one at a time.** `bun run validate`; `bun run validate:tests` one cell first, then the `types.negative`
   cells, then one cell per database, then without a coord; `bun run tests --run-versions newest`, then `bun run tests`;
   `bun run tests:audit`; `bun run docs:check`. Then the new tests on the engines: `bun run tests '<db>/<version>/*/<file>'
   --docker --docker-version closest`, one version at a time, `--wasm` for SQLite and PGlite, and
   `npm run tests -- --run-connectors native` for Node's `node:sqlite`.
4. **The changelog.** [`docs/about/changelog/v2.md`](../docs/about/changelog/v2.md), from the user's side; a change from
   version 1 also in `migrating-from-v1.md` or `behavior-changes-from-v1.md`
   ([`CLAUDE.md`](../CLAUDE.md#when-adding-or-changing-public-behavior), point 5).
