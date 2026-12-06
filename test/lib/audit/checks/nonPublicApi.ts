// Rule `non-public-api` — a file of the tests reaching past the supported surface
// through a relative import.
//
// Threat (same family as `as-any`): an agent that can't do something through
// the PUBLIC library API reaches into the library's internals with a relative
// import (`../../../../../src/sqlBuilders/…`), or pulls test infrastructure that
// isn't meant for tests out of `test/lib/`. Either way the test stops exercising
// the surface real users have, and couples to implementation detail.
//
// Every `.ts` of `test/` that may import `src/` is checked (the tests, and the
// files that aren't tests: `setup.ts`, `domain/`, `runners.ts`, the helpers of
// `test/lib/` and `test/*/lib/`, the templates of the doc code, the bench, the
// environments), in two classes:
//   - **infrastructure**: a file of `test/lib/**` or `test/*/lib/**` that is not
//     a `*.test.ts` (the tools of `test/lib/audit`, `codeIndexer` and
//     `codeSearcher` import nothing of `src/` and aren't walked);
//   - **test**: every other file.
//
// Two arms, one rule:
//   - **`src/`** — a relative import into `src/` (static, `export … from`, a
//     side-effect `import '…'`, or a dynamic `import()`) must name one of these,
//     and nothing else:
//       - an **entry file of the `exports` map** in
//         [`package.json`](../../../../package.json) (`src/exports/v2/…`, and the
//         `src/exports/v1/…` entries kept for the code of version 1), never the
//         module an entry re-exports from: a test imports a public name from the
//         path a user imports it from;
//       - the **testing module of the tests** `src/undistributed/testing/index.ts`,
//         and, from infrastructure only, the **testing module of the
//         infrastructure** `src/undistributed/testing/infra.ts`, which re-export
//         the internal names the tests need, only for names that no entry of the
//         `exports` map exports. The check is per imported name: a name an entry
//         exports must come from that entry, and an import whose names can't be
//         read (a side-effect import, a namespace import, `export *`, a dynamic
//         `import()` not destructured) is a finding.
//     A file doesn't re-export what it takes from a testing module (`export …
//     from` it, or `export { x }` of a binding imported from it).
//   - **non-admitted `test/lib/`** — tests may use only a few sanctioned
//     helpers; everything else in `test/lib/` is infra (the audit itself, the
//     searcher/indexer, container lifecycle, backends, …) and must not be
//     imported from a `*.test.ts`. This arm applies to the cells of the matrix
//     only; the tests of `test/runners/` and `test/environments/` are built on
//     shared helpers of `test/lib/` and are checked by the `src/` arm alone.
//
// `checkTestingModules` checks the testing modules themselves: each export (and
// side-effect import) says why it is there, with a comment right above it or
// above the group of statements it belongs to (no blank line between them).
//
// The entries and the names they export are read from `package.json` and the
// entry files, so they never drift from what ships. Comment references to
// internal files (`[InsertQueryBuilder.ts:205](…/src/queryBuilders/…)`) are NOT
// imports — this walks the AST, so only real import/export/dynamic-import
// specifiers are considered. Domain (`../../domain/…`) and cell-local
// (`./setup.js`) imports are neither `src/` nor `test/lib/`, so they are fine.

import ts from 'typescript6'
import { resolve, dirname } from 'node:path'
import { readFileSync } from 'node:fs'
import type { Finding } from '../types.js'
import { lineOf } from '../ast.js'

const ROOT = new URL('../../../../', import.meta.url).pathname
const SRC = resolve(ROOT, 'src')

// The testing modules, relative to `src/` and without extension: the one of the tests, and the one of the
// infrastructure of the tests.
const TESTING_MODULE = 'undistributed/testing/index'
const TESTING_INFRA_MODULE = 'undistributed/testing/infra'
const TESTING_MODULES = [TESTING_MODULE, TESTING_INFRA_MODULE]

// The entry files the `package.json` `exports` map points at (relative to `src/`, without extension; minus
// `./package.json` and the `./__UNSUPPORTED__/*` escape-hatch wildcard), and every name they export.
const { entries: PUBLIC_ENTRIES, names: PUBLIC_NAMES } = loadPublicEntries()

function loadPublicEntries(): { entries: Set<string>, names: Set<string> } {
    const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'))
    const entries = new Set<string>()
    const names = new Set<string>()
    for (const [key, value] of Object.entries<{ default?: string }>(pkg.exports ?? {})) {
        if (key === './package.json' || key.includes('*') || !value.default) continue
        const entry = value.default.replace(/^\.\//, '').replace(/\.js$/, '')
        entries.add(entry)
        addExportedNames(resolve(SRC, entry + '.ts'), names, new Set())
    }
    return { entries, names }
}

// The names a module exports, read from its syntax: the export lists, the exported declarations and, through
// `export * from`, the names of the module it points at.
function addExportedNames(file: string, names: Set<string>, seen: Set<string>): void {
    if (seen.has(file)) return
    seen.add(file)
    const sf = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false)
    for (const st of sf.statements) {
        if (ts.isExportDeclaration(st)) {
            if (st.exportClause && ts.isNamedExports(st.exportClause)) {
                for (const el of st.exportClause.elements) names.add(el.name.text)
            } else if (st.exportClause && ts.isNamespaceExport(st.exportClause)) {
                names.add(st.exportClause.name.text)
            } else if (st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier)) {
                addExportedNames(resolve(dirname(file), st.moduleSpecifier.text.replace(/\.js$/, '.ts')), names, seen)
            }
        } else if (ts.isExportAssignment(st)) {
            names.add('default')
        } else if (ts.canHaveModifiers(st) && ts.getModifiers(st)?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
            if (ts.isVariableStatement(st)) {
                for (const d of st.declarationList.declarations) if (ts.isIdentifier(d.name)) names.add(d.name.text)
            } else if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st)
                || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st) || ts.isModuleDeclaration(st)) && st.name && ts.isIdentifier(st.name)) {
                names.add(st.name.text)
            }
        }
    }
}

// The few `test/lib/` files a `*.test.ts` of the matrix may import (paths relative to `test/lib/`). Everything else
// under `test/lib/` is infrastructure.
const ADMITTED_TEST_LIB = new Set(['testRunner.js', 'assertType.js', 'queryIntrospection.js'])

export interface NonPublicApiOptions {
    // Check only the `src/` arm: the tests of `test/runners/`, `test/environments/` and `types.negative/`, and the
    // files that aren't tests.
    srcOnly?: boolean | undefined
}

// A file of the infrastructure of the tests: under `test/lib/` or `test/<folder>/lib/`, and not a `*.test.ts`
export function isInfrastructureFile(relFile: string): boolean {
    return /^test\/(lib|[^/]+\/lib)\//.test(relFile) && !relFile.endsWith('.test.ts')
}

export function checkNonPublicApi(sf: ts.SourceFile, file: string, options: NonPublicApiOptions = {}): Finding[] {
    const out: Finding[] = []
    const relFile = file.startsWith(ROOT) ? file.slice(ROOT.length) : file
    const infrastructure = isInfrastructureFile(relFile)
    // The local names bound by an import from a testing module, to find their re-export
    const fromTestingModules = new Set<string>()
    const visit = (n: ts.Node): void => {
        const spec = importSpecifierOf(n)
        if (spec !== undefined && spec.startsWith('.')) {
            const abs = resolve(dirname(file), spec)
            let message: string | undefined
            if (abs.startsWith(SRC + '/')) {
                const mod = abs.slice(SRC.length + 1).replace(/\.(js|ts)$/, '')
                message = classifySrc(mod, n, infrastructure)
                if (!message && TESTING_MODULES.includes(mod)) {
                    message = reExportOfTestingModule(n, mod, fromTestingModules)
                }
            } else if (!options.srcOnly) {
                message = classifyTestLib(abs)
            }
            if (message) out.push({ rule: 'non-public-api', file, line: lineOf(sf, n), message })
        }
        ts.forEachChild(n, visit)
    }
    visit(sf)
    for (const st of sf.statements) {
        if (ts.isExportDeclaration(st) && !st.moduleSpecifier && st.exportClause && ts.isNamedExports(st.exportClause)) {
            for (const el of st.exportClause.elements) {
                const local = (el.propertyName ?? el.name).text
                if (fromTestingModules.has(local)) {
                    out.push({ rule: 'non-public-api', file, line: lineOf(sf, st), message: `re-exports \`${local}\`, taken from a testing module — a file of the tests uses what it takes from \`src/undistributed/testing/\` and doesn't hand it on: a test that needs it imports it from the testing module itself` })
                }
            }
        }
    }
    return out
}

// A re-export of a testing module (`export … from` it) is a finding; the local names an import binds are kept to find
// a later `export { x }` of them.
function reExportOfTestingModule(n: ts.Node, mod: string, fromTestingModules: Set<string>): string | undefined {
    if (ts.isExportDeclaration(n)) {
        return `re-exports from the testing module \`src/${mod}.ts\` — a file of the tests uses what it takes from a testing module and doesn't hand it on: a test that needs it imports it from the testing module itself`
    }
    if (ts.isImportDeclaration(n) && n.importClause) {
        const clause = n.importClause
        if (clause.name) fromTestingModules.add(clause.name.text)
        if (clause.namedBindings && ts.isNamedImports(clause.namedBindings)) {
            for (const el of clause.namedBindings.elements) fromTestingModules.add(el.name.text)
        }
    }
    return undefined
}

function importSpecifierOf(n: ts.Node): string | undefined {
    if ((ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
        return n.moduleSpecifier.text
    }
    if (isDynamicImport(n)) {
        const arg = n.arguments[0]
        if (arg && ts.isStringLiteral(arg)) return arg.text
    }
    return undefined
}

function isDynamicImport(n: ts.Node): n is ts.CallExpression {
    return ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword
}

function classifySrc(mod: string, n: ts.Node, infrastructure: boolean): string | undefined {
    if (PUBLIC_ENTRIES.has(mod)) return undefined
    if (mod === TESTING_MODULE || (mod === TESTING_INFRA_MODULE && infrastructure)) {
        const names = importedNamesOf(n)
        if (names === undefined) {
            return `imports \`src/${mod}.ts\` without naming what it takes — import from a testing module only by name (\`import { a } from …\`, or a destructured \`const { a } = await import(…)\`), so each name can be checked against the public paths`
        }
        const publicNames = names.filter(name => PUBLIC_NAMES.has(name))
        if (publicNames.length > 0) {
            return `imports ${publicNames.map(name => `\`${name}\``).join(', ')} from the testing module \`src/${mod}.ts\`, but a path of the package exports it — import it from that entry (\`src/exports/v2/…\`); a testing module is only for the names no entry of the package.json \`exports\` exports`
        }
        return undefined
    }
    if (mod === TESTING_INFRA_MODULE) {
        return `imports \`src/${mod}.ts\`, the testing module of the infrastructure of the tests (the files of \`test/lib/\` and \`test/*/lib/\` that aren't tests) — a test imports from the public paths (\`src/exports/v2/…\`) and, for what no path exports, from \`src/undistributed/testing/index.ts\`, or uses a helper of the infrastructure`
    }
    const testing = infrastructure
        ? '`src/undistributed/testing/infra.ts` or `src/undistributed/testing/index.ts`'
        : '`src/undistributed/testing/index.ts`'
    return `imports \`src/${mod}\`, not an entry of the package.json \`exports\` — import a public name from its entry (\`src/exports/v2/…\`), never from the module that entry re-exports from, and an internal name from the testing module ${testing}, which says why each name is there. If the public API can't do what the test needs, the gap belongs in the library, not behind a relative import`
}

// The names an import takes from its module (the name in the module, not the local alias), or undefined when they
// can't be read.
function importedNamesOf(n: ts.Node): string[] | undefined {
    if (ts.isImportDeclaration(n)) {
        const clause = n.importClause
        if (!clause) return undefined
        const names: string[] = []
        if (clause.name) names.push('default')
        const bindings = clause.namedBindings
        if (bindings) {
            if (!ts.isNamedImports(bindings)) return undefined
            for (const el of bindings.elements) names.push((el.propertyName ?? el.name).text)
        }
        return names
    }
    if (ts.isExportDeclaration(n)) {
        if (!n.exportClause || !ts.isNamedExports(n.exportClause)) return undefined
        return n.exportClause.elements.map(el => (el.propertyName ?? el.name).text)
    }
    if (isDynamicImport(n)) {
        const holder = ts.isAwaitExpression(n.parent) ? n.parent.parent : n.parent
        if (!holder || !ts.isVariableDeclaration(holder) || !ts.isObjectBindingPattern(holder.name)) return undefined
        const names: string[] = []
        for (const el of holder.name.elements) {
            const name = el.propertyName ?? el.name
            if (el.dotDotDotToken || !(ts.isIdentifier(name) || ts.isStringLiteral(name))) return undefined
            names.push(name.text)
        }
        return names
    }
    return undefined
}

function classifyTestLib(abs: string): string | undefined {
    const lib = abs.match(/\/test\/lib\/(.+)$/)
    if (lib && !ADMITTED_TEST_LIB.has(lib[1]!)) {
        return `imports test infrastructure \`test/lib/${lib[1]}\` — a *.test.ts may use only the admitted helpers (${[...ADMITTED_TEST_LIB].join(', ')}). Use one of those, or move the shared behaviour into one`
    }
    return undefined
}

// The testing modules themselves: each export, and each side-effect import, says why it is there with a comment right
// above it, or above the group of statements it belongs to (statements with no blank line between them).
export function checkTestingModules(): Finding[] {
    const out: Finding[] = []
    for (const mod of TESTING_MODULES) {
        const file = resolve(SRC, mod + '.ts')
        const text = readFileSync(file, 'utf8')
        const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
        let previousEnd = -1
        for (const st of sf.statements) {
            const reasoned = ts.isExportDeclaration(st) || (ts.isImportDeclaration(st) && !st.importClause)
            if (reasoned) {
                const comments = ts.getLeadingCommentRanges(text, st.pos) ?? []
                const startLine = sf.getLineAndCharacterOfPosition(st.getStart(sf)).line
                const inGroup = previousEnd >= 0 && comments.length === 0 && sf.getLineAndCharacterOfPosition(previousEnd).line === startLine - 1
                if (comments.length === 0 && !inGroup) {
                    out.push({ rule: 'non-public-api', file: 'src/' + mod + '.ts', line: startLine + 1, message: 'an export of a testing module without its reason — write above it, in a short comment, what it is for and why the test can\'t see it through the public surface (a group of statements with no blank line between them shares the comment above the first)' })
                }
                previousEnd = st.getEnd()
            } else {
                previousEnd = -1
            }
        }
    }
    return out
}
