// Configuration for monocart-coverage-reports (MCR), consumed by
// vitest-monocart-coverage when --coverage-format=monocart is passed
// under vitest. MCR auto-discovers this file via the file name.
//
// The bun branch of --coverage-format=monocart does NOT read this
// file — it goes through test/lib/coverage/lcovToMonocart.ts, which
// drives MCR programmatically with options tuned to istanbul input
// (bun's lcov is collapsed to lines, so the V8 report isn't usable
// there). Keep config knobs that matter to both paths in sync by
// hand when adjusting.
//
// Format note: this is .mjs (not .ts) because MCR's config loader
// uses Node's native require/import — no TypeScript transformer is
// in scope when MCR resolves its config, so a .ts file errors with
// "Unknown file extension". JSDoc + the @type import below keeps it
// typechecked under tsc via verbatim-import inference.

// The object-form filter is evaluated top-to-bottom; the first
// matching pattern wins. Negative entries come first so they
// pre-empt the catch-all at the bottom.
const scope = process.env['TS_SQL_QUERY_COVERAGE_SCOPE'] ?? 'library'
// The runners are excluded from `library` file by file (`*QueryRunner.ts`, the errorMappers/ folders,
// the functions of SQLite and the files only the runners use); the other files of src/queryRunners/ are
// the library's: the root ones and the parameters of each database queryRunnerParams binds
// (libraryFilesOfTheRunners). Kept in sync with vitest.config.ts, bunfig.toml and write_scoped_bunfig
// (test/runners/general/CoveragePartition.test.ts derives the lists from the imports of src/ and checks them).
const libraryFilesOfTheRunners = [
    'src/queryRunners/postgreSql/postgreSqlParamTypes.ts',
    'src/queryRunners/postgreSql/postgreSqlParamMetadata.ts',
    'src/queryRunners/postgreSql/postgreSqlDateTimeText.ts',
    'src/queryRunners/postgreSql/postgreSqlIdentifiers.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBParamTypes.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBIdentifiers.ts',
    'src/queryRunners/sqlServer/sqlServerParamTypes.ts',
    'src/queryRunners/oracle/oracleParamTypes.ts',
    'src/queryRunners/oracle/oracleParamMetadata.ts',
]
const runnerOnlyFiles = [
    'src/queryRunners/postgreSql/pgConfiguration.ts',
    'src/queryRunners/postgreSql/postgreSqlSessionTimeZone.ts',
    'src/queryRunners/postgreSql/postgresJsSettings.ts',
    'src/queryRunners/postgreSql/postgresTransactionOutcome.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBTransactionRollback.ts',
    'src/queryRunners/mySqlMariaDB/mySqlMariaDBAffectedRows.ts',
    'src/queryRunners/oracle/oracleSessionTimeZone.ts',
    'src/queryRunners/sqlite/sqliteParamTypes.ts',
    'src/queryRunners/sqlite/sqliteStatements.ts',
]
const glob = (files, value) => Object.fromEntries(files.map((f) => ['**/' + f, value]))
const filter = {
    '**/node_modules/**': false,
    '**/test/**': false,
    '**/src/undistributed/**': false,
    ...(scope === 'runners'
        ? {
              '**/src/queryRunners/**/errorMappers/**': false,
              ...glob(libraryFilesOfTheRunners, false),
              '**/src/queryRunners/*QueryRunner.ts': true,
              '**/src/queryRunners/*/**': true,
              '**/src/**': false,
          }
        : scope === 'mappers'
          ? { '**/src/queryRunners/**/errorMappers/**': true, '**/src/**': false }
          : scope === 'all'
            ? { '**/src/**': true }
            : {
                  '**/src/queryRunners/*QueryRunner.ts': false,
                  '**/src/queryRunners/*/*QueryRunner.ts': false,
                  '**/src/queryRunners/**/errorMappers/**': false,
                  '**/src/queryRunners/sqlite/functions/**': false,
                  ...glob(runnerOnlyFiles, false),
                  '**/src/**': true,
              }),
}

/** @type {import('monocart-coverage-reports').CoverageReportOptions} */
const config = {
    name: 'ts-sql-query coverage',
    outputDir: '.test-report/coverage',
    // Native V8 byte-range report (the differentiating feature
    // vs. istanbul-style html) + a terminal summary so green/red
    // is visible without opening the browser. `lcov: true` is
    // shorthand for also writing lcov.info alongside, which keeps
    // CI consumers happy.
    reports: ['v8', 'console-summary'],
    lcov: true,

    // MCR does NOT honour vitest's `coverage.exclude` automatically
    // when used as a custom provider via vitest-monocart-coverage;
    // its own filtering is the only path. Keep `filter` in sync
    // with vitest.config.ts (`test.coverage`) and bunfig.toml
    // (`coveragePathIgnorePatterns`) so all three entry points
    // produce coverage for the same set of files, per the tests
    // CLI's `--coverage-scope` (TS_SQL_QUERY_COVERAGE_SCOPE):
    // `library` (default), `runners`, `mappers` or `all`.
    //
    // sourceFilter applies to the source files; entryFilter to the
    // V8 raw-coverage entries before sourcemap unpacking (under the
    // vitest+v8 path vitest's own collector already produces entries
    // for src files only, so it is belt-and-braces).
    sourceFilter: filter,
    entryFilter: filter,
}

export default config
