// Configuration for monocart-coverage-reports (MCR), consumed by
// vitest-monocart-coverage when --coverage-format=monocart is passed
// under vitest. MCR auto-discovers this file via the file name.
//
// The bun branch of --coverage-format=monocart does NOT read this
// file — it goes through test/lib/coverage/lcovToMonocart.ts, which
// drives MCR programmatically with options tuned to istanbul input
// (bun's lcov is collapsed to lines, so the V8 report isn't usable
// there). Keep config knobs that matter to both paths in sync by
// hand when adjusting (the scope of the files is shared already).
//
// Format note: MCR's config loader uses the runtime's native import,
// with no TypeScript transformer of its own. This file imports
// test/lib/coverage/scopes.ts, so under Node it needs the type
// stripping of Node 22.18 or later (as the lint does). The JSDoc
// @type below keeps it typechecked.

import { chosenScope, monocartFilter } from './test/lib/coverage/scopes.ts'

// The files of the scope the tests CLI chose (`--coverage-scope`, TS_SQL_QUERY_COVERAGE_SCOPE), written once in
// test/lib/coverage/scopes.ts. The object-form filter is evaluated top-to-bottom; the first matching pattern wins.
const filter = monocartFilter(chosenScope())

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

    // MCR does NOT honour vitest's `coverage.include` when used as a custom provider via
    // vitest-monocart-coverage; its own filter is the only path, and it comes from the same
    // module as vitest's and bun's (test/lib/coverage/scopes.ts).
    //
    // sourceFilter applies to the source files; entryFilter to the
    // V8 raw-coverage entries before sourcemap unpacking (under the
    // vitest+v8 path vitest's own collector already produces entries
    // for src files only, so it is belt-and-braces).
    sourceFilter: filter,
    entryFilter: filter,
}

export default config
