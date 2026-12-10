# The API of TypeScript in the tooling

The tools of `test/` that read TypeScript with the compiler open its API through one module,
[`tsApi.ts`](./tsApi.ts):

| Tool | What it asks the API |
|---|---|
| The audit (`tests:audit`, [`audit/`](./audit/)) | the syntax tree of each file it checks |
| The authoring tools (`tests:propagate`, `tests:mark`, `tests:sync-transform`, [`authoring/`](./authoring/)) | the syntax of a cell file (its imports); for the `await`s to rewrite in a `-sync` cell, a program per cell over the texts it is given (`openProgramOverTexts`) and its checker |
| The code indexer (`tests:index*`, [`codeIndexer/`](./codeIndexer/CODE_INDEXER.md)) | one program over `src/` and `test/` and its checker |
| `test/runners/general/PlainTemporalValues.test.ts`, `RecursiveTypes.test.ts`, `CoveragePartition.test.ts`, `AuditMeaninglessType.test.ts` | the syntax of each module they read |
| `test/runners/general/CodeIndexTwins.test.ts` | a program over the texts it is given and its checker |
| `test/runners/general/PackageExports.test.ts` | the export lists of each file of `src/exports/`, whatever their layout |
| `test/runners/general/NonNullElements.test.ts`, `AnyWildcards.test.ts`, `InstanceofRows.test.ts`, `OverrideParameters.test.ts`, `SqlBuilderBoundary.test.ts`, `WildcardAliases.test.ts`, `AnyAsBaseline.test.ts` (through `test/runners/lib/anyAsCounts.ts`) | one program over `src/` and its checker: the types of what each one checks (the elements read with `x[y]!`, a wildcard, the class of an `instanceof`, the parameters of an override, the names of the operations of the SqlBuilder, the bridges called) |
| [`signatureDoc.ts`](./signatureDoc.ts) | the signature a call resolves to and its JSDoc (what the hover shows) |
| [`apiReport.ts`](./apiReport.ts) (`api/v2.api.md`, [`MAINTAINING.md` § The public API](../../MAINTAINING.md#the-public-api)) | the syntax of the declarations the build publishes: the exports of each path of version 2, followed through the imports and re-exports to their declarations |

## How it works

The API of TypeScript 7.1 (`typescript/async`, the `typescript` package) is a client: the compiler runs in a
process of its own, the server, and the client asks it over a pipe. The syntax trees it sends are plain objects
of the client (`node.forEachChild`, `getStart`, `getText`, `parent` all work locally); the program, its checker,
its symbols and its types live in the server and every question is a request.

- **The server is chosen in one place.** `openTsApi()` starts **tsrs** (the port of TypeScript 7 to Rust, the
  `tsrs` package) by default, and **tsgo** (the `tsc` of `typescript`) with `openTsApi('tsgo')`;
  `tests:index` takes `--ts-server tsgo`. The client is the `typescript` package, and so is the
  tsgo server; tsrs is its port to Rust, a release behind on the version number, serving the same
  API: the two servers gave the same index, row for row. tsrs is 3–4 times faster and holds half the memory.
- **The asynchronous API, on Bun and Node.** The synchronous one (`typescript/sync`) doesn't start on Bun (it
  reads an internal of the pipes of Node), and these tools run on both.
- **Nothing else of TypeScript.** The tooling never imports the root module `typescript`, which has no API in version 7
  (the lint rule `no-restricted-imports` of `test/` and `scripts/` reports it), nor a TypeScript 6.
- **The options of a program come from the server.** `openProgram` reads the tsconfig with `parseConfigFile`
  and passes what it returns: compiler options written by hand as text (`module: 'nodenext'`) make the
  7.1 RC panic.
- **A tree outlives its lease.** `parseSourceText` creates the source file in the server, keeps the tree the
  client received and releases the remote copy; `parseSourceFiles` parses a batch with a few requests in
  flight.
- **The checker is asked a batch at a time.** A request costs a round trip, so the indexer asks
  `getSymbolAtLocation` for every reference of a file at once, and maps each symbol to its row once
  (`Resolver` in [`codeIndexer/resolve.ts`](./codeIndexer/resolve.ts)): millions of references asked one by
  one would cost tens of minutes of round trips.
- **Close what you open.** The server is a child process: a command line closes its API at the end, in a
  `finally` (`api.close()`, or `closeSharedTsApi()` for the one `sharedTsApi()` opens on first use).
- **A server that dies is an error, not a hang.** When the server exits before `close()` (killed, out of
  memory), the client of `typescript/async` doesn't reject the requests in flight: on Bun the tool waits for
  ever, on Node it may end with code 0 and its work half done. `openTsApi` starts the server at once and
  watches it: its exit rejects every pending and later request with `The server of the TypeScript API (tsrs,
  pid N) exited during the work (signal …)`, and sets the exit code of the process to 1, so a tool that
  catches the error still fails (in a worker of the tests, `bun test --parallel` or vitest, that code stays in the
  worker and doesn't reach the run: there the rejected request fails the test that made it). It reads internals of the client: `client`, `connect` and
  `sendRequestWithTiming` before it starts the server, `process` and `connection` once the server runs; when
  one is gone it refuses to open with an error that names it, and closes the server it already started (but
  without `client.process`, a known limit: it has no handle, nor pid, of the server to close, and the tool hangs
  after that error instead of ending). A listener on the stdin of the server keeps a write to a dead server (EPIPE) from ending the process before
  the exit is reported. The pipe can also fail a request before the exit reaches the process (under load, a write
  fails with EPIPE, or the connection is already closed): a request that loses its connection waits for the exit
  (at most 5 s from its failure, `lostConnectionWaitMs` of `openTsApi`; not at all when the process already knows
  the exit) and fails with the death of the server, its exit code already set. [`TsApiServerExit.test.ts`](../runners/general/TsApiServerExit.test.ts) kills a server
  on Bun and on Node (a runtime that isn't installed is skipped, and the name of the test says so).

Differences of the syntax tree of TypeScript 7 a tool meets (the 6 → 7.1 port changed these and nothing else):
`node.forEachChild(cb)` and `node.getModifiers()` are methods; `EndOfFileToken` is `EndOfFile`; the guards
`isGetAccessorDeclaration`, `isSetAccessorDeclaration`, `isMethodSignatureDeclaration`, `isParameterDeclaration`,
`isPropertySignatureDeclaration`, `isStringLiteralLikeNode` and `isTypeAssertion` have new names; the `?` of a
member is `postfixToken`; `import type` is `importClause.phaseModifier === SyntaxKind.TypeKeyword`; and an
`implements X` is a `TypeReferenceNode` (`typeName`), while an `extends X` is an
`ExpressionWithTypeArguments` (`expression`).

## How it was checked

The port from TypeScript 6 (the `typescript6` alias, removed) kept every output, on the same tree:

- the audit: the raw findings of every check over the whole matrix, before the suppressions (308), the same;
- the authoring tools: `sync-transform` of a whole async cell, `mark` and `--unmark` over several cells and
  `propagate seed` + `from` of a new test, the same edits byte for byte;
- the code indexer: every table the same, row for row with ids replaced by their natural keys, but for 145
  references to a property of a union (`x.columns` on `PlainSelectData | CompoundSelectData`), which resolve
  to the same member of the other constituent: TypeScript 7 orders the declarations of a union property
  differently. The index built with tsgo as the server is the same as with tsrs, row for row.

The times and the memory are in [`test/BENCHMARKS.md`](../BENCHMARKS.md#the-tools-of-the-compiler-api).
