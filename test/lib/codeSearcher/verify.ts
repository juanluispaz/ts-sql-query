#!/usr/bin/env bun
// Standalone unit checks for the code SEARCHER — kept OUT of the test/ matrix on purpose (it is
// not a *.test.ts, so the runner never collects it; run it via `tests:where-is:check`). Two phases:
//   1. PURE logic (no index, no DB): the `--coord` matrix matching and the door/section/level/preset
//      arg model — fast, deterministic, always runs.
//   2. OUTPUT REGRESSION (against the built index): a small golden set asserting that the query +
//      render layers still produce the expected reports, so a broken query/render is caught. It is
//      SKIPPED (not failed) when the index isn't built. Volatile inputs (line numbers) are DERIVED
//      from the index, never hard-coded, so unrelated edits don't spuriously break it.
//
// Mirrors the indexer's verify.ts: a `check()` helper, a failure count, a non-zero exit on failure.

import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve as resolvePath } from 'node:path'
import { SymbolFlags } from 'typescript/async'
import type { Symbol as TsSymbol } from 'typescript/async'
import { coordMatch, coordMatchAny, coordDbMatchAny, coordDbMatches, cellFromPath, DEFAULT_SECTIONS, DEFAULT_FILTERS, render } from './render.js'
import { parseArgs, buildOptions } from './search.js'
import { openIndexDbReadonly } from '../codeIndexer/db.js'
import { readMeta } from './meta.js'
import * as Q from './queries.js'
import { openProgram, openTsApi } from '../tsApi.js'
import { collectRefPositions } from '../codeIndexer/extractTests.js'
import { findTwins } from '../codeIndexer/resolve.js'
import { walkFiles } from '../codeIndexer/walk.js'
import type { QueryDb } from '../codeIndexer/db.js'
import type { Sections } from './render.js'

let failures = 0
function check(name: string, ok: boolean, detail = ''): void {
    console.log(`  ${ok ? '✓' : '✗'} ${name}${ok || !detail ? '' : ` — ${detail}`}`)
    if (!ok) failures++
}
const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

// The operations of SqlBuilder.ts that no code of src/ reaches by name, each with the reason. Any other
// operation without a caller is a gap of the keyof bridge (CODE_INDEXER.md, pattern 1). The operations are the
// members of its interfaces Sql… and Aggregate…, but the groups of SqlBuilder… (what isn't an operation) and the
// options and values an operation receives (SqlOperationOptions, SqlOperationValues).
const OPERATIONS_WITHOUT_CALLER: Record<string, string> = {
    zonedAddDurationRejecting:
        'chosen into a variable before the call (`rejecting` in src/typeSystem/zonedDateTimes.ts): the bridge reads only a literal passed as an argument',
    zonedSubtractDurationRejecting:
        'chosen into a variable before the call (`rejecting` in src/typeSystem/zonedDateTimes.ts): the bridge reads only a literal passed as an argument',
}

// Every identifier of the test blocks of a file, resolved in a program of its own (the file and what it
// imports, nothing deduplicated): its line/col → the declarations it binds to, as `path:line:col` of their start.
interface Recomputed {
    tokens: Map<string, Set<string>>
}
async function recomputeRefs(files: readonly string[], db: QueryDb): Promise<Map<string, Recomputed>> {
    const out = new Map<string, Recomputed>()
    const api = await openTsApi()
    try {
        const abs = new Set(files.map((f) => resolvePath(f)))
        const { program, checker } = await openProgram(api, 'test/tsconfig.json', (f) => abs.has(resolvePath(f)))
        const sfOf = new Map<string, Awaited<ReturnType<typeof program.getSourceFile>>>()
        const locationsOf = async (sym: TsSymbol): Promise<Set<string>> => {
            let target = sym
            if (sym.flags & SymbolFlags.Alias) target = await checker.getAliasedSymbol(sym).catch(() => sym)
            const locs = new Set<string>()
            for (const d of target.declarations) {
                if (!sfOf.has(d.path)) sfOf.set(d.path, await program.getSourceFile(d.path))
                const sf = sfOf.get(d.path)
                if (!sf) continue
                // d.path is the canonical key of the file (lower case on macOS); its name is the path of the index
                const rel = relative(process.cwd(), sf.fileName)
                if (!rel.startsWith('src/')) continue
                const node = await d.resolve()
                if (!node) continue
                const lc = sf.getLineAndCharacterOfPosition(node.getStart(sf))
                locs.add(`${rel}:${lc.line + 1}:${lc.character + 1}`)
            }
            return locs
        }
        for (const file of files) {
            const sf = await program.getSourceFile(resolvePath(file))
            if (!sf) throw new Error(`${file} is not in the program`)
            const blocks = db.all<{ start_line: number; end_line: number }>(`SELECT start_line, end_line FROM test_block WHERE file=?`, [file])
            const inBlock = (line: number): boolean => blocks.some((b) => line >= b.start_line && line <= b.end_line)
            const refs = collectRefPositions(sf, sf).filter((r) => inBlock(r.line))
            const syms = await checker.getSymbolAtLocation(refs.map((r) => r.node))
            const tokens = new Map<string, Set<string>>()
            for (let i = 0; i < refs.length; i++) {
                const sym = syms[i]
                tokens.set(`${refs[i]!.line}:${refs[i]!.col}`, sym ? await locationsOf(sym) : new Set())
            }
            out.set(file, { tokens })
        }
    } finally {
        await api.close()
    }
    return out
}

// A representative matrix cell + a cell carrying a test-file path (for the 4th coord level).
const cell = { db: 'postgres', version: 'newest', connector: 'pg' }
const cellFile = { ...cell, file: 'test/db/postgres/newest/pg/select.basic.test.ts' }

console.log('code-searcher verify (pure logic — no index)\n')

console.log('── --coord matching (segments, glob, brace, file basename, general) ──')
check('db-only coord matches the db', coordMatch(cell, 'postgres'))
check('db-only coord rejects another db', !coordMatch(cell, 'mysql'))
check('cell coord matches db/version', coordMatch(cell, 'postgres/newest'))
check('cell coord rejects wrong version', !coordMatch(cell, 'postgres/oldest'))
check('glob * matches any connector', coordMatch(cell, 'postgres/*/pg'))
check('brace {a,b} matches a member', coordMatch(cell, 'postgres/*/{pg,postgres}'))
check('brace {a,b} rejects a non-member', !coordMatch(cell, 'postgres/*/{mysql2,pglite}'))
check('connector is exact, not substring', !coordMatch({ ...cell, connector: 'pg' }, 'postgres/newest/pglite'))
check('4th level matches the file basename', coordMatch(cellFile, 'postgres/newest/pg/select.basic.test.ts'))
check('4th level glob matches by basename', coordMatch(cellFile, 'postgres/newest/pg/select.*'))
check('4th level glob rejects a different file', !coordMatch(cellFile, 'postgres/newest/pg/select.order-by*'))
check('a cell with no file fails a file coord', !coordMatch(cell, 'postgres/newest/pg/select.basic.test.ts'))
check('empty patterns match everything', coordMatchAny(cell, []))
check('coordMatchAny is a union (OR)', coordMatchAny(cell, ['mysql', 'postgres']))
check('coordMatchAny rejects when none match', !coordMatchAny(cell, ['mysql', 'oracle']))

console.log('\n── --coord db-segment matching (db-only dimensions; general is db-agnostic) ──')
check('general always matches a db focus', coordDbMatchAny('general', ['postgres']))
check('db-only matches its db', coordDbMatchAny('postgres', ['postgres']))
check('db-only drops other dbs', !coordDbMatchAny('mysql', ['postgres']))
check('no coords → everything matches', coordDbMatchAny('mysql', []))
check('coordDbMatches reads the db segment', coordDbMatches('postgres', 'postgres/newest/pg'))
check('coordDbMatches rejects a wrong db', !coordDbMatches('mysql', 'postgres/newest'))

console.log('\n── the door/section/level/preset arg model (parseArgs + buildOptions) ──')
// defaults: an un-flagged search reproduces the classic report
const base = buildOptions(parseArgs(['--search', 'orderBy']))
check('no overrides → DEFAULT_SECTIONS', eq(base.sections, DEFAULT_SECTIONS))
check('no overrides → DEFAULT_FILTERS', eq(base.filters, DEFAULT_FILTERS))
check('--search sets the exact door', parseArgs(['--search', 'orderBy']).exact === 'orderBy')

// section levels
check('--tests detail is accepted', parseArgs(['--search', 'x', '--tests', 'detail']).sectionOverrides.tests === 'detail')
check('--limitation full is accepted', parseArgs(['--search', 'x', '--limitation', 'full']).sectionOverrides.limitation === 'full')
check(
    '--signature public-interface accepted',
    parseArgs(['--search', 'x', '--signature', 'public-interface']).sectionOverrides.signature === 'public-interface',
)
check('invalid --chain level → error', parseArgs(['--search', 'x', '--chain', 'bogus']).error !== null)
check('invalid --tests level → error', parseArgs(['--search', 'x', '--tests', 'partial']).error !== null)

// the default report is short: classification + declared, every other section off
check(
    'default = classification + declared only',
    Object.entries(base.sections).every(([k, v]) => (k === 'classification' || k === 'declared' ? v === 'summary' : v === 'none')),
)
// task presets: a whole section set (what a preset doesn't name is off), explicit flags on top
const presetOf = (name: string, ...more: string[]) => buildOptions(parseArgs(['--search', 'x', '--for', name, ...more])).sections
const onlyThese = (s: Sections, on: Partial<Sections>) => {
    const want = new Map<string, string>(Object.entries(on))
    return Object.entries(s).every(([k, v]) => v === (want.get(k) ?? 'none'))
}
check('preset reach = classification + chain strict', onlyThese(presetOf('reach'), { classification: 'summary', chain: 'strict' }))
check(
    'preset overrides = declared full + ref-implements full + version-gates',
    onlyThese(presetOf('overrides'), { declared: 'full', refImplements: 'full', versionGates: 'summary' }),
)
const tyb = presetOf('type-bug')
check('preset type-bug sets declared full', tyb.declared === 'full')
check('preset type-bug sets signature full', tyb.signature === 'full')
check('preset type-bug raises ref-type-arg', tyb.refTypeArg === 'summary')
check('preset type-bug raises neg-types full', tyb.negTypes === 'full')
check('preset type-bug raises not-applicable', tyb.notApplicable === 'summary')
check('preset type-bug drops chain', tyb.chain === 'none')
check('preset type-bug leaves emitted-sql off', tyb.emittedSql === 'none')
check(
    'preset type-change raises every --ref-* role',
    (() => {
        const s = presetOf('type-change')
        return [s.refReturn, s.refImplements, s.refTypeArg, s.refParam, s.refField, s.refNew, s.refProperty, s.refBrand].every((v) => v === 'summary')
    })(),
)
const prop = presetOf('propagate')
check('preset propagate sets tests gaps', prop.tests === 'gaps')
check(
    'preset propagate raises the five name-scoped markers',
    prop.bugs === 'summary' &&
        prop.limitation === 'summary' &&
        prop.notSupported === 'summary' &&
        prop.notApplicable === 'summary' &&
        prop.mockOnly === 'summary',
)
check('preset propagate leaves cell-caveats off without --coord', prop.cellCaveats === 'none')
check('preset propagate raises cell-caveats full with --coord', presetOf('propagate', '--coord', 'postgres').cellCaveats === 'full')
check('explicit --cell-caveats beats the --coord raise', presetOf('propagate', '--coord', 'postgres', '--cell-caveats', 'summary').cellCaveats === 'summary')
check(
    'preset overview = the long cross-world report',
    onlyThese(presetOf('overview'), {
        classification: 'summary',
        declared: 'summary',
        signature: 'summary',
        chain: 'strict',
        refImplements: 'summary',
        docs: 'summary',
        simplified: 'summary',
        tests: 'summary',
        negTypes: 'summary',
    }),
)
// `bare` turns every section off; an explicit flag still turns one back on (no `--none` spam needed)
const bare = buildOptions(parseArgs(['--search', 'x', '--for', 'bare']))
check(
    'preset bare turns every section off',
    Object.values(bare.sections).every((v) => v === 'none'),
)
const bareSurface = buildOptions(parseArgs(['--search', 'x', '--for', 'bare', '--surface', 'own']))
check(
    'bare + explicit flag shows only that',
    bareSurface.sections.surface === 'own' && bareSurface.sections.classification === 'none' && bareSurface.sections.chain === 'none',
)
check(
    'bare keeps cell-caveats off even with --coord',
    buildOptions(parseArgs(['--search', 'x', '--for', 'bare', '--coord', 'postgres'])).sections.cellCaveats === 'none',
)
// NOT-APPLICABLE is a first-class section, distinct from --limitation
check('--not-applicable summary parses', parseArgs(['--search', 'x', '--not-applicable', 'summary']).sectionOverrides.notApplicable === 'summary')
check('bare --not-applicable → summary', parseArgs(['--search', 'x', '--not-applicable']).sectionOverrides.notApplicable === 'summary')
check(
    'not-applicable is NOT the same as limitation',
    (() => {
        const s = buildOptions(parseArgs(['--search', 'x', '--not-applicable', 'full', '--limitation', 'none'])).sections
        return s.notApplicable === 'full' && s.limitation === 'none'
    })(),
)
// NOT-SUPPORTED is a first-class section too — the external-runtime boundary (engine / engine
// version / build / driver), permanent here and never folded into --limitation (actionable debt).
check('--not-supported summary parses', parseArgs(['--search', 'x', '--not-supported', 'summary']).sectionOverrides.notSupported === 'summary')
check('bare --not-supported → summary', parseArgs(['--search', 'x', '--not-supported']).sectionOverrides.notSupported === 'summary')
check('--not-supported defaults to none', buildOptions(parseArgs(['--search', 'x'])).sections.notSupported === 'none')
check(
    'not-supported is NOT the same as limitation',
    (() => {
        const s = buildOptions(parseArgs(['--search', 'x', '--not-supported', 'full', '--limitation', 'none'])).sections
        return s.notSupported === 'full' && s.limitation === 'none'
    })(),
)
check(
    'not-supported is NOT the same as not-applicable',
    (() => {
        const s = buildOptions(parseArgs(['--search', 'x', '--not-supported', 'full', '--not-applicable', 'none'])).sections
        return s.notSupported === 'full' && s.notApplicable === 'none'
    })(),
)
// MOCK-ONLY is the FIFTH first-class marker — a LIVE test whose input is mocked, never folded
// into NOT-APPLICABLE (which means "validated in the dialects that support it").
check('--mock-only summary parses', parseArgs(['--search', 'x', '--mock-only', 'summary']).sectionOverrides.mockOnly === 'summary')
check('bare --mock-only → summary', parseArgs(['--search', 'x', '--mock-only']).sectionOverrides.mockOnly === 'summary')
check('--mock-only defaults to none', buildOptions(parseArgs(['--search', 'x'])).sections.mockOnly === 'none')
check(
    'mock-only is NOT the same as not-applicable',
    (() => {
        const s = buildOptions(parseArgs(['--search', 'x', '--mock-only', 'full', '--not-applicable', 'none'])).sections
        return s.mockOnly === 'full' && s.notApplicable === 'none'
    })(),
)
check('--for bare silences mock-only', buildOptions(parseArgs(['--search', 'x', '--for', 'bare'])).sections.mockOnly === 'none')
check('explicit flag overrides the preset', presetOf('reach', '--chain', 'none').chain === 'none')
check('explicit flag adds to the preset', presetOf('reach', '--docs', 'summary').docs === 'summary')
check('explicit flag overrides type-bug', presetOf('type-bug', '--ref-type-arg', 'none').refTypeArg === 'none')
check('unknown --for task → error', parseArgs(['--search', 'x', '--for', 'nope']).error !== null)
check('a removed preset name → error', parseArgs(['--search', 'x', '--for', 'emission-bug']).error !== null)

check('--cell-caveats full is accepted', parseArgs(['--search', 'x', '--cell-caveats', 'full']).sectionOverrides.cellCaveats === 'full')
// --cell-caveats is coord-scoped but NEVER errors on a missing --coord — it renders an explanatory
// note instead (one consistent behaviour, explicit or preset), so the reader is never surprised.
check('--cell-caveats w/o --coord does not error', parseArgs(['--search', 'x', '--cell-caveats', 'full']).error === null)
check(
    'cellFromPath parses a cell',
    eq(cellFromPath('test/db/mariadb/newest/mariadb/update.returning.test.ts'), {
        db: 'mariadb',
        version: 'newest',
        connector: 'mariadb',
        file: 'update.returning.test.ts',
    }),
)
check('cellFromPath rejects a non-cell path', cellFromPath('test/lib/codeSearcher/render.ts') === null)

// coords + filters + removed flags
check('--coord is repeatable (accumulates)', eq(parseArgs(['--search', 'x', '--coord', 'a', '--coord', 'b']).filterOverrides.coord, ['a', 'b']))
check('--test-name-pattern parses a regex', parseArgs(['--search', 'x', '--test-name-pattern', 'insens']).filterOverrides.testNamePattern instanceof RegExp)
check('--search-mode was removed → error', parseArgs(['--search', 'x', '--search-mode', 'name']).error !== null)
check('unexpected argument → error', parseArgs(['--search', 'x', '--bogus']).error !== null)
check('--index sets the index path, not --db', parseArgs(['--search', 'x', '--index', '/tmp/i.sqlite']).index === '/tmp/i.sqlite')

console.log('\n── the --ref-* family (references by role) + --refs shortcut + --location-target produces ──')
// the rename: --producers/--implemented-by → --ref-return/--ref-implements
check('--ref-return full is accepted', parseArgs(['--search', 'x', '--ref-return', 'full']).sectionOverrides.refReturn === 'full')
check('--ref-implements summary is accepted', parseArgs(['--search', 'x', '--ref-implements', 'summary']).sectionOverrides.refImplements === 'summary')
check('--ref-type-arg full is accepted', parseArgs(['--search', 'x', '--ref-type-arg', 'full']).sectionOverrides.refTypeArg === 'full')
check('--ref-param full is accepted', parseArgs(['--search', 'x', '--ref-param', 'full']).sectionOverrides.refParam === 'full')
check('--ref-field full is accepted', parseArgs(['--search', 'x', '--ref-field', 'full']).sectionOverrides.refField === 'full')
check('--ref-new full is accepted', parseArgs(['--search', 'x', '--ref-new', 'full']).sectionOverrides.refNew === 'full')
check('--ref-property summary is accepted', parseArgs(['--search', 'x', '--ref-property', 'summary']).sectionOverrides.refProperty === 'summary')
check('--ref-brand full is accepted', parseArgs(['--search', 'x', '--ref-brand', 'full']).sectionOverrides.refBrand === 'full')
// a BARE section flag turns it on at its lightest non-none level (no explicit level needed)
check('bare --ref-brand → summary', parseArgs(['--search', 'x', '--ref-brand']).sectionOverrides.refBrand === 'summary')
check('bare --chain → strict', parseArgs(['--search', 'x', '--chain']).sectionOverrides.chain === 'strict')
check('bare --surface → own', parseArgs(['--search', 'x', '--surface']).sectionOverrides.surface === 'own')
check(
    'bare flag does NOT eat the next flag',
    (() => {
        const a = parseArgs(['--search', 'x', '--ref-brand', '--surface', 'all'])
        return a.sectionOverrides.refBrand === 'summary' && a.sectionOverrides.surface === 'all' && a.error === null
    })(),
)
check('bare --refs → summary (whole family)', buildOptions(parseArgs(['--search', 'x', '--refs'])).sections.refBrand === 'summary')
check('explicit bad level still errors', parseArgs(['--search', 'x', '--ref-brand', 'bogus']).error !== null)
check('--surface all is accepted', parseArgs(['--search', 'x', '--surface', 'all']).sectionOverrides.surface === 'all')
check('--surface own is accepted', parseArgs(['--search', 'x', '--surface', 'own']).sectionOverrides.surface === 'own')
check('--surface summary → error (old level)', parseArgs(['--search', 'x', '--surface', 'summary']).error !== null)
check('old --producers flag → error', parseArgs(['--search', 'x', '--producers', 'full']).error !== null)
check('old --implemented-by flag → error', parseArgs(['--search', 'x', '--implemented-by', 'full']).error !== null)
// --refs shortcut: sets the whole family; explicit per-role flag still wins; bad level errors
check(
    '--refs full sets the whole ref family',
    (() => {
        const s = buildOptions(parseArgs(['--search', 'x', '--refs', 'full'])).sections
        return (
            s.refReturn === 'full' &&
            s.refImplements === 'full' &&
            s.refTypeArg === 'full' &&
            s.refParam === 'full' &&
            s.refField === 'full' &&
            s.refNew === 'full' &&
            s.refProperty === 'full' &&
            s.refBrand === 'full'
        )
    })(),
)
check(
    'explicit --ref-return overrides --refs',
    buildOptions(parseArgs(['--search', 'x', '--refs', 'full', '--ref-return', 'none'])).sections.refReturn === 'none',
)
check(
    '--refs beats a preset, is beaten by flag',
    buildOptions(parseArgs(['--search', 'x', '--for', 'overrides', '--refs', 'none'])).sections.refImplements === 'none',
)
check('invalid --refs level → error', parseArgs(['--search', 'x', '--refs', 'bogus']).error !== null)
// --location-target gains `produces` (forward: the type the enclosing fn returns)
check('--location-target produces parses', parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'produces']).locationTarget === 'produces')
check(
    '--location-target enclosing-all parses',
    parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'enclosing-all']).locationTarget === 'enclosing-all',
)
check('--location-target enclosing still default', parseArgs(['--search-location', 'src/x.ts:1']).locationTarget === 'enclosing')
// --location-target gains `types` / `types-all` (forward: the indexed types referenced on the line /
// across the whole function) — terminal navigation reports, the dual of --ref-type-arg
check('--location-target types parses', parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'types']).locationTarget === 'types')
check('--location-target types-all parses', parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'types-all']).locationTarget === 'types-all')
// --location-target gains `brand` (forward: the marker symbol a `[sym]: T` line keys on) — dual of --ref-brand
check('--location-target brand parses', parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'brand']).locationTarget === 'brand')
check('invalid --location-target → error', parseArgs(['--search-location', 'src/x.ts:1', '--location-target', 'bogus']).error !== null)

// ── 2. output regression against the built index (skipped if it isn't there) ──
const INDEX = 'test/lib/codeIndexer/generated/code-index.sqlite'
if (!existsSync(INDEX)) {
    console.log('\n── output regression: SKIPPED (no index — run `tests:index` to enable) ──')
} else {
    console.log('\n── output regression (built index; rebuild with `tests:index` if these lag the tree) ──')
    const db = await openIndexDbReadonly(INDEX)
    const meta = readMeta(db)
    // render a NAME search the way the CLI does (door → opts → render); returns the markdown report.
    const report = (flags: string[]): string => {
        const a = parseArgs(flags)
        return render(db, a.exact!, buildOptions(a), meta)
    }
    // derive volatile line numbers from the index so unrelated edits don't break the asserts
    // Every overload of virtualColumnFromFragment in TableOf, found by name: a signature spans several lines, and the
    // line a type is on moves with the format, so the check reads each line of each overload
    const vcffOverloads = Q.members(db, 'virtualColumnFromFragment').filter((m) => m.owner === 'TableOf' && m.path === 'src/tables/Table.ts')
    const hsSrc = Q.members(db, '[source]').find((m) => m.owner === 'HasSource')
    try {
        // query layer — precise regression of the dimensions added this session
        check(
            'brand reverse: `source` brands HasSource',
            Q.referencesByRole(db, 'source', 'brand').some((r) => r.enclosing_owner === 'HasSource'),
        )
        check(
            'brand forward: the HasSource[source] line keys on `source`',
            !!hsSrc && Q.brandKeysAt(db, hsSrc.path, hsSrc.start_line).some((b) => b.ref_name === 'source'),
            hsSrc ? '' : 'no [source] member',
        )
        check(
            'types forward: a vcff overload names the alias + carries a def span',
            vcffOverloads.some((m) => {
                for (let line = m.start_line; line <= m.end_line; line++) {
                    if (Q.typesReferencedAt(db, m.path, line).some((r) => r.ref_name === 'NSourceAllowingNoTableOrViewRequired' && r.def_end !== null))
                        return true
                }
                return false
            }),
            vcffOverloads.length ? '' : 'no vcff member',
        )
        check(
            'surface own: HasSource declares `[source]`',
            Q.surfaceOf(db, 'HasSource', 'own').some((m) => m.name === '[source]'),
        )
        check(
            'surface full: AbstractSelect shows own + inherited members',
            (() => {
                const s = Q.surfaceOf(db, 'AbstractSelect', 'full')
                return s.some((m) => m.is_own === 1) && s.some((m) => m.is_own === 0)
            })(),
        )
        check(
            'surface rows carry a span (end_line)',
            Q.surfaceOf(db, 'HasSource', 'own').every((m) => typeof m.end_line === 'number'),
        )
        check(
            'chain: addOrderBy is reached by the public orderBy',
            Q.callChain(db, 'addOrderBy', false, meta.resolved).hops.some((h) => h.caller === 'orderBy'),
        )
        // render layer — section composition, the span standard, the bare preset, not-found
        check('render: orderBy classifies as public-surface', /public-surface/.test(report(['--search', 'orderBy', '--classification', 'summary'])))
        check('render: surface lines render a span', /spans lines/.test(report(['--search', 'SelectExpression', '--for', 'bare', '--surface', 'own'])))
        check(
            'render: `--for bare --surface own` shows ONLY the surface',
            (() => {
                const r = report(['--search', 'SelectExpression', '--for', 'bare', '--surface', 'own'])
                return /## (Surface|Sibling API)/.test(r) && !/## Classification/.test(r)
            })(),
        )
        check(
            'render: "exposed by" tells the interface of the simplified map from the real one (limit)',
            /`SelectExpression` \(simplified\).*`SelectExpression`(?! \(simplified)/.test(report(['--search', 'limit', '--classification', 'summary'])),
        )
        check(
            'render: "Direct callers" lists each caller once, with its lines (addOrderBy)',
            (report(['--search', 'addOrderBy', '--for', 'bare', '--chain', 'strict']).match(/^- `addOrderByClauseFromString` .*:\d+, \d+/gm) ?? []).length ===
                1,
        )
        check('render: a missing symbol reads "not found"', /not found/i.test(report(['--search', 'ZzNotARealSymbol_xyz', '--classification', 'summary'])))

        // the findings of the review of the searcher (one check each)
        const SQL_BUILDERS = ['PostgreSqlSqlBuilder', 'MySqlSqlBuilder', 'MariaDBSqlBuilder', 'SqliteSqlBuilder', 'SqlServerSqlBuilder', 'OracleSqlBuilder']
        check(
            'private members are indexed, with their access (appendCompoundOperator)',
            Q.members(db, 'appendCompoundOperator').some((m) => m.access === 'private'),
        )
        check(
            'chain: the keyof bridge takes inList up to the public in',
            Q.callChain(db, 'inList', false, meta.resolved).hops.some((h) => h.caller === 'in'),
        )
        check(
            'keyof bridge from the contextual type: durationAdd has a caller (through a helper of typeSystem/)',
            Q.callChain(db, 'durationAdd', false, meta.resolved).hops.length > 0,
        )
        check(
            'public_impl by heritage: ValueSourceNode.allowWhen is internal',
            Q.members(db, 'allowWhen').some((m) => m.owner === 'ValueSourceNode' && m.visibility === 'internal'),
        )
        check(
            'public_impl by heritage still marks AbstractSelect.orderBy',
            Q.members(db, 'orderBy').some((m) => m.owner === 'AbstractSelect' && m.visibility === 'public_impl'),
        )
        check(
            'reconcile: no computed key nor protected member as a gap',
            db.all<{ n: number }>(`SELECT count(*) AS n FROM reconcile_gap WHERE member_name LIKE '[%' OR member_name='facadeOf'`)[0]!.n === 0,
        )
        check(
            '--ref-new of a class reaches the `new` of its facade constructor (SelectQueryBuilder)',
            /## Referenced in a construction/.test(report(['--search', 'SelectQueryBuilder', '--for', 'bare', '--ref-new', 'summary'])),
        )
        check(
            '--ref-implements: concat lists the six SQL builders of the dialects',
            (() => {
                const r = report(['--search', 'concat', '--for', 'bare', '--ref-implements', 'full'])
                return SQL_BUILDERS.every((c) => r.includes(`\`${c}\``))
            })(),
        )
        check(
            '--declared lists the members (virtualColumnFromFragment in Table, View and Values)',
            (() => {
                const r = report(['--search', 'virtualColumnFromFragment', '--for', 'bare', '--declared', 'full'])
                return ['src/tables/Table.ts', 'src/tables/View.ts', 'src/tables/Values.ts'].every((p) => r.includes(p))
            })(),
        )
        check(
            'classification names the import path of v2 (PostgreSqlConnection)',
            report(['--search', 'PostgreSqlConnection', '--for', 'bare', '--classification', 'summary']).includes('ts-sql-query/postgresql'),
        )
        check(
            'classification says a name is only in a deprecated path of v1 (IDEncrypter)',
            /v1.*deprecated/i.test(report(['--search', 'IDEncrypter', '--for', 'bare', '--classification', 'summary'])),
        )
        check(
            'inverse search lists only resolved API (no `expect`)',
            (() => {
                // The test found by its name, and the block the inverse search finds from a line inside it; the test
                // also refers to names that resolve to no declaration of the library (`result`, `name`)
                const file = 'test/db/postgres/newest/pg/select.basic.test.ts'
                const named = db.all<{ start_line: number; end_line: number }>(`SELECT start_line, end_line FROM test_block WHERE file=? AND name=?`, [
                    file,
                    'list-organizations-ordered-by-name',
                ])[0]
                const tb = named ? Q.enclosingTestBlock(db, file, named.start_line + 1) : null
                if (!tb) return false
                const api = Q.testBlockApi(db, tb.id).map((a) => a.symbol_name)
                return api.includes('selectFrom') && !api.some((n) => n === 'expect' || n === 'result' || n === 'name')
            })(),
        )
        check(
            'the tests of test/runners/ and test/environments/ are indexed',
            db.all<{ n: number }>(`SELECT count(DISTINCT version) AS n FROM test_block WHERE version IN ('runners', 'environments')`)[0]!.n === 2,
        )
        check(
            '--version-gates says when the symbol has no gate of its own',
            /no gate inside/i.test(report(['--search', 'buildCompoundCore', '--for', 'bare', '--version-gates', 'summary'])),
        )
        check('identical test files are resolved once (meta.deduplicated_test_files)', Number(meta.map['deduplicated_test_files'] ?? '0') > 0)
        check(
            "no test ref whose name the index doesn't have",
            db.all<{ n: number }>(`SELECT count(*) AS n FROM test_ref WHERE symbol_name NOT IN (SELECT name FROM symbol UNION SELECT name FROM member)`)[0]!
                .n === 0,
        )

        // the findings of the audit of the searcher
        {
            // The simplified master and the code agree member for member: not one gap, whatever its name or side (a
            // protected member a def shows, Connection.compatibilityVersion, is documented there; a field no interface
            // declares, DynamicConditionBuilder.definition, isn't missing).
            const gaps = db
                .all<{ g: string }>(`SELECT simplified_name || '.' || member_name || ' (' || side || ')' AS g FROM reconcile_gap
                WHERE source='master' ORDER BY 1`)
                .map((r) => r.g)
            check(
                'reconcile (master): no gap at all between simplifiedQueryDefinition.ts and the code',
                gaps.length === 0,
                `${gaps.length} gap(s): ${gaps.slice(0, 10).join(', ')}`,
            )
            // The full reassembly of the doc pages follows `extends` and `implements` as the master does: a context of a
            // type adapter shows the members of TypeAdapterContext, and CustomBooleanTypeAdapter the optional transforms
            // of TypeAdapter.
            const docGaps = db
                .all<{ g: string }>(`SELECT simplified_name || '.' || member_name || ' (' || side || ')' AS g FROM reconcile_gap
                WHERE source='doc' ORDER BY 1`)
                .map((r) => r.g)
            check(
                'reconcile (doc): no gap at all between the doc pages and the code',
                docGaps.length === 0,
                `${docGaps.length} gap(s): ${docGaps.slice(0, 10).join(', ')}`,
            )
            check(
                'reconcile (doc): the defs that inherit are reconciled (TypeAdapterValueToDBContext, CustomBooleanTypeAdapter)',
                db.all<{ n: number }>(`SELECT count(*) AS n FROM reconcile WHERE source='doc'
                    AND simplified_name IN ('TypeAdapterValueToDBContext', 'CustomBooleanTypeAdapter')`)[0]!.n === 2,
            )
            check(
                'reconcile (master): the defs are reconciled (Connection, Table, DynamicConditionExpression)',
                db.all<{ n: number }>(`SELECT count(*) AS n FROM reconcile WHERE source='master'
                    AND simplified_name IN ('Connection', 'Table', 'DynamicConditionExpression')`)[0]!.n === 3,
            )
        }
        {
            const detail = report(['--search', 'PgPoolQueryRunner', '--for', 'bare', '--tests', 'detail'])
            const summary = report(['--search', 'PgPoolQueryRunner', '--for', 'bare', '--tests', 'summary'])
            check(
                '--tests lists a suite a helper declares (PgPoolQueryRunner → describeRunnerContract)',
                /test\/runners\/postgres\/PgPoolQueryRunner\.test\.ts\s+\(suite runners, db postgres, \d+ test/.test(detail) &&
                    detail.includes('describeRunnerContract('),
            )
            check(
                '--tests counts the suites apart from the matrix tests on newest',
                /- query-runner tests \(test\/runners\/\): \d+ in \d+ file/.test(summary) && !/matrix tests: .*postgres \d+\/\d+/.test(summary),
            )
        }
        check(
            'keyof bridge through a conditional: zonedUntil and yearMonthWithRejecting have a caller',
            ['zonedUntil', 'yearMonthWithRejecting'].every((op) => Q.callChain(db, op, false, meta.resolved).hops.length > 0),
        )
        {
            const orphans = db
                .all<{ name: string }>(`SELECT DISTINCT m.name FROM member m JOIN symbol s ON s.id=m.symbol_id JOIN module mo ON mo.id=s.module_id
                WHERE mo.path='src/sqlBuilders/SqlBuilder.ts' AND s.kind='interface' AND s.name NOT LIKE 'SqlBuilder%'
                AND s.name NOT IN ('SqlOperationOptions', 'SqlOperationValues') AND (s.name LIKE 'Sql%' OR s.name LIKE 'Aggregate%')
                AND NOT EXISTS (SELECT 1 FROM invocation i WHERE i.resolved_member_id=m.id) ORDER BY m.name`)
                .map((r) => r.name)
            const unexplained = orphans.filter((o) => !(o in OPERATIONS_WITHOUT_CALLER))
            const stale = Object.keys(OPERATIONS_WITHOUT_CALLER).filter((o) => !orphans.includes(o))
            check(
                'every operation of SqlBuilder.ts has a caller, or the reason it has none',
                unexplained.length === 0 && stale.length === 0,
                `without caller: ${unexplained.join(', ')}; listed but called: ${stale.join(', ')}`,
            )
        }
        {
            const file = 'test/runners/general/DataTypeOperations.test.ts'
            const line =
                readFileSync(file, 'utf8')
                    .split('\n')
                    .findIndex((l) => l.includes('= DynamicConditionOfVersion1<')) + 1
            check(
                'a local alias of an import is a ref under the name it imports (DynamicConditionOfVersion1)',
                line > 0 &&
                    db.all<{ n: number }>(
                        `SELECT count(*) AS n FROM test_ref r JOIN test_block b ON b.id=r.test_block_id
                    JOIN symbol s ON s.id=r.resolved_symbol_id JOIN module mo ON mo.id=s.module_id
                    WHERE b.file=? AND r.line=? AND r.symbol_name='DynamicCondition' AND mo.path LIKE 'src/exports/v1/%'`,
                        [file, line],
                    )[0]!.n === 1,
            )
        }
        {
            const ownImpl = (cls: string): boolean => Q.members(db, 'concat').some((m) => m.owner === cls)
            const r = report(['--search', 'concat', '--for', 'bare', '--ref-implements', 'full']).split('\n')
            check(
                '--ref-implements says which dialect overrides concat and from which class each one inherits it',
                SQL_BUILDERS.every((c) => {
                    const l = r.find((x) => x.includes(`class \`${c}\``))
                    return !!l && (ownImpl(c) ? /implementation spans/.test(l) : /inherits it from `\w+`/.test(l))
                }),
            )
            // every `new` of the class or of its facade constructor in src/, read from the source, is a site of the report
            const NEW = /new SelectQueryBuilder(Of)?\(/
            const expected = new Set<string>()
            for (const path of walkFiles('src', '.ts')) {
                const lines = readFileSync(path, 'utf8').split('\n')
                for (let i = 0; i < lines.length; i++) if (NEW.test(lines[i]!)) expected.add(`${path}:${i + 1}`)
            }
            const sites = new Set(
                report(['--search', 'SelectQueryBuilder', '--for', 'bare', '--ref-new', 'full'])
                    .split('\n')
                    .map((l) => /^- (src\/[^:]+:\d+) /.exec(l)?.[1])
                    .filter((x): x is string => !!x),
            )
            check(
                '--ref-new lists every `new` of the class and of its facade constructor (new SelectQueryBuilderOf), and nothing else',
                expected.size > 0 && eq([...sites].sort(), [...expected].sort()),
                `report ${sites.size}, source ${expected.size}`,
            )
        }
        {
            // A twin gets the rows of its representative; resolved on its own, it must give the same refs. And no
            // identifier of a test block that resolves to an indexed declaration may be left out by the name filter.
            const groups = [...findTwins(walkFiles('test/db/postgres/newest', '.test.ts'))]
            const pair = groups.find(([rep]) => rep.endsWith('/select.basic.test.ts')) ?? groups[0]
            const twin = pair?.[1][0]
            const aliasFile = 'test/runners/general/DataTypeOperations.test.ts'
            const indexed = new Set(
                db
                    .all<{ loc: string }>(`SELECT mo.path || ':' || s.start_line || ':' || s.start_col AS loc FROM symbol s JOIN module mo ON mo.id=s.module_id
                UNION SELECT mo.path || ':' || m.start_line || ':' || m.start_col FROM member m JOIN symbol s ON s.id=m.symbol_id JOIN module mo ON mo.id=s.module_id`)
                    .map((r) => r.loc),
            )
            const stored = (file: string): Map<string, string | null> =>
                new Map(
                    db
                        .all<{ at: string; loc: string | null }>(
                            `SELECT r.line || ':' || r.col AS at,
                        COALESCE((SELECT mo.path || ':' || m.start_line || ':' || m.start_col FROM member m JOIN symbol s ON s.id=m.symbol_id JOIN module mo ON mo.id=s.module_id WHERE m.id=r.resolved_member_id),
                                 (SELECT mo.path || ':' || s.start_line || ':' || s.start_col FROM symbol s JOIN module mo ON mo.id=s.module_id WHERE s.id=r.resolved_symbol_id)) AS loc
                 FROM test_ref r JOIN test_block b ON b.id=r.test_block_id WHERE b.file=?`,
                            [file],
                        )
                        .map((r) => [r.at, r.loc]),
                )
            if (!twin) {
                check('a twin to compare with its representative', false, 'no twin among the postgres newest cells')
            } else {
                const recomputed = await recomputeRefs([twin, aliasFile], db)
                for (const file of [twin, aliasFile]) {
                    const rows = stored(file)
                    const tokens = recomputed.get(file)!.tokens
                    const lost = [...tokens].filter(([at, locs]) => [...locs].some((l) => indexed.has(l)) && !rows.has(at)).map(([at]) => at)
                    check(
                        `no identifier that resolves to an indexed declaration is left out (${file})`,
                        lost.length === 0,
                        `lost at ${lost.slice(0, 5).join(', ')}`,
                    )
                    if (file !== twin) continue
                    const differ = [...rows]
                        .filter(([at, loc]) => {
                            const locs = tokens.get(at)
                            return !locs || (loc === null ? [...locs].some((l) => indexed.has(l)) : !locs.has(loc))
                        })
                        .map(([at]) => at)
                    check(
                        `a twin resolved on its own gives the refs of its representative (${twin})`,
                        rows.size > 0 && differ.length === 0,
                        `differ at ${differ.slice(0, 5).join(', ')}`,
                    )
                }
            }
        }
    } finally {
        db.close()
    }
}

console.log(`\n${failures === 0 ? 'OK — all searcher checks pass' : `FAILED — ${failures} check(s) broken`}`)
process.exit(failures === 0 ? 0 : 1)
