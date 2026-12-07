#!/usr/bin/env bun
// Orchestrator + CLI entry for `bun run tests:audit`. Runs the structural
// symmetry check, then the anti-cheat content rules over every cell, applies
// the `tests-audit-disable-*` suppressions, reports, and exits 1 on any error.
// See AUDIT.md.

import { readFileSync } from 'node:fs'
import type * as ts from 'typescript/ast'
import type { API } from 'typescript/async'
import { closeSharedTsApi, openTsApi, parseSourceFiles } from '../tsApi.js'
import { pendingSyncRewrites } from '../authoring/syncTransform.js'

import { runSymmetryCheck } from './symmetry.js'
import { cellTestFiles, outsideMatrixTestFiles, supportFiles, typesNegativeTestFiles } from './walk.js'
import { scanIgnores, applyIgnores } from './ignores.js'
import { checkMirrorImage } from './checks/mirrorImage.js'
import { checkMockOnlyConnection } from './checks/mockOnlyConnection.js'
import { checkUuidLiterals } from './checks/uuidLiteral.js'
import { checkAsAny, checkAnyType, checkAsUnknownAs, checkMeaninglessCast, checkMeaninglessType, checkTypeCast } from './checks/asAny.js'
import { checkNonPublicApi, checkTestingModules, loadPublicEntries } from './checks/nonPublicApi.js'
import { checkManualConnection } from './checks/manualConnection.js'
import { checkMarkerPlacement } from './checks/markerPlacement.js'
import { checkCommentedTests } from './checks/commentedTest.js'
import { checkGroupedCommentedTests } from './checks/groupedCommentedTests.js'
import { checkFocusedTests } from './checks/focusedTest.js'
import { checkEmptySnapshots } from './checks/emptySnapshot.js'
import { checkSuppressions } from './checks/suppressions.js'
import { checkRegistrationSkip } from './checks/registrationSkip.js'
import { checkTautologies } from './checks/tautology.js'
import { checkNoValidation } from './checks/noValidation.js'
import { checkWeakMatcher } from './checks/weakMatcher.js'
import { checkCloseTo } from './checks/closeTo.js'
import { checkNoOpExpect } from './checks/noOpExpect.js'
import { checkNonDeterministicInput } from './checks/nonDeterministicInput.js'
import { reportFindings } from './report.js'
import { coordMatch, coordMatchAny, cellFromPath } from '../coords.js'
import type { Finding } from './types.js'

interface Args {
    explain: boolean
    strict: boolean
    all: boolean
    only: string | null
    coords: string[]
}

function parseArgs(argv: string[]): Args {
    const a: Args = { explain: false, strict: false, all: false, only: null, coords: [] }
    for (let i = 0; i < argv.length; i++) {
        const t = argv[i]!
        if (t === '--explain') a.explain = true
        else if (t === '--strict') a.strict = true
        else if (t === '--all') a.all = true
        else if (t === '--only') a.only = argv[++i] ?? null
        else if (t.startsWith('--only=')) a.only = t.slice('--only='.length)
        else if (!t.startsWith('-')) a.coords.push(t)
    }
    return a
}

// Scope the cell files (and the databases for the symmetry check) to the
// positional coords, mirroring the `tests` CLI. Unmatched coords are an error.
function scopeByCoords(allFiles: string[], coords: string[]): { files: string[]; dbs: Set<string>; unmatched: string[] } {
    const cells = allFiles.map((f) => ({ f, cell: cellFromPath(f) }))
    const files: string[] = []
    const dbs = new Set<string>()
    for (const { f, cell } of cells) {
        if (cell && coordMatchAny(cell, coords)) {
            files.push(f)
            dbs.add(cell.db)
        }
    }
    const unmatched = coords.filter((c) => !isOutsideMatrixCoord(c) && !cells.some(({ cell }) => cell !== null && coordMatch(cell, c)))
    return { files, dbs, unmatched }
}

// A coord of the tests outside the matrix (`runners[/…]`, `environments[/…]`, as
// the `tests` CLI spells them) selects the files under `test/<coord>`, with `*`
// and `{a,b}` as in the cell coords.
function isOutsideMatrixCoord(coord: string): boolean {
    return /^(runners|environments)(\/|$)/.test(coord)
}
function outsideMatrixCoordMatch(file: string, coord: string): boolean {
    const pattern = coord
        .replace(/\/+$/, '')
        .replace(/[.+^$()|[\]\\]/g, '\\$&')
        .replace(/\{([^}]*)\}/g, (_, alts: string) => `(${alts.split(',').join('|')})`)
        .replace(/\*/g, '[^/]*')
    return new RegExp(`^test/${pattern}(/|$)`).test(file)
}

// Run a file through a raw-finding producer, then apply the `--only` filter and
// the `tests-audit-disable-*` suppressions (emitting `unused-ignore` for stale
// directives). Shared by the walked-cell pass and the negative-type ts-ignore
// pass below.
function auditFile(file: string, content: string, sf: ts.SourceFile, only: string | null, produce: (sf: ts.SourceFile) => Finding[]): Finding[] {
    let raw = produce(sf)
    if (only) raw = raw.filter((f) => f.rule === only)

    const { directives, meta } = scanIgnores(content, file)
    const kept = applyIgnores(raw, directives)

    for (const d of directives) {
        const ran = !only || only === d.rule
        if (ran && !d.used) {
            meta.push({
                rule: 'unused-ignore',
                file,
                line: d.line,
                message: `stale tests-audit-disable for ${d.rule}: matches no ${d.rule} finding on the target line`,
            })
        }
    }
    return [...kept, ...meta]
}

// Parse the files a chunk at a time (the parses of a chunk in flight together), and audit each one in
// order: the trees of one chunk are all that is held at once.
async function auditFiles(
    api: API,
    files: string[],
    only: string | null,
    produce: (sf: ts.SourceFile, file: string) => Finding[],
    findings: Finding[],
): Promise<void> {
    const CHUNK = 256
    for (let start = 0; start < files.length; start += CHUNK) {
        const chunk = files.slice(start, start + CHUNK)
        const texts = chunk.map((f) => readFileSync(f, 'utf8'))
        const trees = await parseSourceFiles(api, chunk, texts)
        for (let i = 0; i < chunk.length; i++) {
            const file = chunk[i]!
            findings.push(...auditFile(file, texts[i]!, trees[i]!, only, (sf) => produce(sf, file)))
        }
    }
}

async function runContentChecks(
    api: API,
    only: string | null,
    files: string[],
    negativeFiles: string[],
    outsideMatrixFiles: string[],
    support: string[],
    testingModules: boolean,
): Promise<Finding[]> {
    const findings: Finding[] = []
    await loadPublicEntries(api)

    // checkMirrorImage emits `mock-only` / `mirror-image` / `one-sided-guard`;
    // checkMockOnlyConnection emits `mock-only` too (the request form — an
    // unjustified `ctx.mockOnlyConnection()`, vs mirrorImage's skip form);
    // checkUuidLiterals emits `uuid-literal`; checkAsAny emits `as-any`;
    // checkAnyType emits `any-type`; checkAsUnknownAs emits `as-unknown-as`;
    // checkMeaninglessCast emits `meaningless-cast`; checkMeaninglessType emits
    // `meaningless-type`; checkTypeCast emits `type-cast`; checkNonPublicApi emits `non-public-api`;
    // checkCommentedTests emits `commented-test-reason`; checkGroupedCommentedTests
    // emits `grouped-commented-tests`; checkFocusedTests emits
    // `focused-test`; checkEmptySnapshots emits `empty-snapshot`;
    // checkSuppressions emits `ts-ignore` / `ts-expect-error` /
    // `eslint-disable-type` / `eslint-disable-other`; checkRegistrationSkip emits
    // `skipped-test-reason` / `skip-real-db`; checkMarkerPlacement emits
    // `misplaced-marker`; checkTautologies emits `tautology`;
    // checkNoValidation emits `no-assertion-runtime` / `empty-catch` /
    // `weak-boolean`; checkWeakMatcher emits `weak-matcher`; checkCloseTo emits
    // `close-to`; checkNoOpExpect emits `no-op-expect`; checkNonDeterministicInput
    // emits `non-deterministic-input`; checkManualConnection emits
    // `manual-connection`.
    await auditFiles(
        api,
        files,
        only,
        (sf, file) => [
            ...checkMirrorImage(sf, file),
            ...checkMockOnlyConnection(sf, file),
            ...checkUuidLiterals(sf, file),
            ...checkAsAny(sf, file),
            ...checkAnyType(sf, file),
            ...checkAsUnknownAs(sf, file),
            ...checkMeaninglessCast(sf, file),
            ...checkMeaninglessType(sf, file),
            ...checkTypeCast(sf, file),
            ...checkNonPublicApi(sf, file),
            ...checkCommentedTests(sf, file),
            ...checkGroupedCommentedTests(sf, file),
            ...checkFocusedTests(sf, file),
            ...checkEmptySnapshots(sf, file),
            ...checkSuppressions(sf, file),
            ...checkRegistrationSkip(sf, file),
            ...checkMarkerPlacement(sf, file),
            ...checkTautologies(sf, file),
            ...checkNoValidation(sf, file),
            ...checkWeakMatcher(sf, file),
            ...checkCloseTo(sf, file),
            ...checkNoOpExpect(sf, file),
            ...checkNonDeterministicInput(sf, file),
            ...checkManualConnection(sf, file),
        ],
        findings,
    )

    // The negative-type cells run ONLY the `ts-ignore` rule (a `@ts-ignore` is
    // forbidden there too) and the `src/` arm of `non-public-api` (their imports
    // compile like any other); every other rule would false-positive on tests
    // that deliberately fail to compile. See walk.ts § typesNegativeTestFiles.
    await auditFiles(
        api,
        negativeFiles,
        only,
        (sf, file) => [...checkSuppressions(sf, file, /*tsIgnoreOnly*/ true), ...checkNonPublicApi(sf, file, { srcOnly: true })],
        findings,
    )

    // The tests outside the matrix (`test/runners/`, `test/environments/`) run
    // ONLY the `src/` arm of `non-public-api`. See walk.ts § outsideMatrixTestFiles.
    await auditFiles(api, outsideMatrixFiles, only, (sf, file) => checkNonPublicApi(sf, file, { srcOnly: true }), findings)

    // The files of test/ that aren't tests (setup.ts, domain/, the helpers of
    // test/lib/ and test/*/lib/, the templates, the bench) run ONLY the `src/`
    // arm of `non-public-api`. See walk.ts § supportFiles.
    await auditFiles(api, support, only, (sf, file) => checkNonPublicApi(sf, file, { srcOnly: true }), findings)

    // The testing modules of src/undistributed/testing/: each export with its reason.
    if (testingModules && (!only || only === 'non-public-api')) {
        findings.push(...(await checkTestingModules(api)))
    }

    return findings
}

async function main(): Promise<number> {
    const args = parseArgs(process.argv.slice(2))

    let files = cellTestFiles()
    let dbFilter: Set<string> | undefined
    if (args.coords.length > 0) {
        const scoped = scopeByCoords(files, args.coords)
        if (scoped.unmatched.length > 0) {
            console.error(`tests:audit: no cell files match coord(s): ${scoped.unmatched.join(', ')}`)
            return 2
        }
        files = scoped.files
        dbFilter = scoped.dbs
        console.log(`Scope: ${args.coords.join(' ')} — ${files.length} file(s) across ${dbFilter.size} database(s)`)
        console.log('')
    }

    // The negative-type cells the `ts-ignore` rule additionally scans, scoped to
    // the same databases when coords are given (their db is the path segment
    // after `test/db/`; they have no connector cell, so coordMatch doesn't apply).
    let negFiles = typesNegativeTestFiles()
    if (dbFilter) negFiles = negFiles.filter((f) => dbFilter.has(f.split('/')[2] ?? ''))

    // The tests outside the matrix: all of them without coords, else those their
    // own coords (`runners/…`, `environments/…`) select.
    let outsideFiles = outsideMatrixTestFiles()
    // The files that aren't tests: all of them without coords, else those of
    // the scoped cells and those the coords outside the matrix select.
    let support = supportFiles()
    if (args.coords.length > 0) {
        const outsideCoords = args.coords.filter(isOutsideMatrixCoord)
        outsideFiles = outsideFiles.filter((f) => outsideCoords.some((c) => outsideMatrixCoordMatch(f, c)))
        const scopedCellDirs = new Set(files.map((f) => f.slice(0, f.lastIndexOf('/') + 1)))
        support = support.filter((f) => scopedCellDirs.has(f.slice(0, f.lastIndexOf('/') + 1)) || outsideCoords.some((c) => outsideMatrixCoordMatch(f, c)))
    }

    // Symmetry is a whole-matrix invariant; it always runs over every cell and
    // returns `symmetry` Findings that flow through the SAME report + severity
    // pipeline as the content rules (its severity is RULE_SEVERITY['symmetry']).
    // We honour `--only` and the coord scope on the REPORTED findings (the canon
    // is still computed from the whole matrix).
    let symFindings = runSymmetryCheck()
    if (args.only && args.only !== 'symmetry') symFindings = []
    if (args.coords.length > 0) {
        const scoped = new Set(files)
        symFindings = symFindings.filter((f) => scoped.has(f.file))
    }

    // A file of a -sync cell that `tests:sync-transform` would still rewrite (an `await` copied from an
    // asynchronous cell passes there without running the query synchronously), or where it warns of what
    // has no synchronous form: `sync-pending`.
    const syncFindings: Finding[] = []
    if (!args.only || args.only === 'sync-pending') {
        for (const p of await pendingSyncRewrites(files).finally(closeSharedTsApi)) {
            if (p.rewrites)
                syncFindings.push({
                    rule: 'sync-pending',
                    file: p.file,
                    line: 1,
                    message: `${p.rewrites} rewrite(s) of the asynchronous form pending: run tests:sync-transform ${p.file}`,
                })
            for (const w of p.warnings) {
                const line = /^line (\d+)/.exec(w)
                syncFindings.push({ rule: 'sync-pending', file: p.file, line: line ? Number(line[1]) : 1, message: `tests:sync-transform warns: ${w}` })
            }
        }
    }

    console.log('')
    console.log('Audit findings (symmetry + sync form + anti-cheat)')
    const api = await openTsApi()
    const content = await runContentChecks(api, args.only, files, negFiles, outsideFiles, support, args.coords.length === 0).finally(() => api.close())
    const findings = [...symFindings, ...syncFindings, ...content]
    const { errors } = reportFindings(findings, args)

    const ok = errors === 0
    console.log('')
    console.log(ok ? 'Audit passed.' : 'Audit FAILED.')
    return ok ? 0 : 1
}

process.exit(await main())
