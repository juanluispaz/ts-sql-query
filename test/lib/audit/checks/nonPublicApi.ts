// Rule `non-public-api` — a test reaching past the supported surface through a
// relative import.
//
// Threat (same family as `as-any`): an agent that can't do something through
// the PUBLIC library API reaches into the library's internals with a relative
// import (`../../../../../src/sqlBuilders/…`), or pulls test infrastructure that
// isn't meant for tests out of `test/lib/`. Either way the test stops exercising
// the surface real users have, and couples to implementation detail.
//
// Two arms, one rule:
//   - **`src/`** — a relative import into `src/` (static, `export … from`, or a
//     dynamic `import()`) must name one of these, and nothing else:
//       - an **entry file of the `exports` map** in
//         [`package.json`](../../../../package.json) (`src/exports/v2/…`, and the
//         `src/exports/v1/…` entries kept for the code of version 1), never the
//         module an entry re-exports from: a test imports a public name from the
//         path a user imports it from;
//       - the **testing module** `src/undistributed/testing/…`, which re-exports
//         the internal names a test needs, only for names that no entry of the
//         `exports` map exports. The check is per imported name: a name an entry
//         exports must come from that entry, and an import whose names can't be
//         read (a namespace import, `export *`, a dynamic `import()` not
//         destructured) is a finding.
//     A file of `SRC_STRUCTURE_FILES` is exempt from this arm: its subject is the
//     module structure itself.
//   - **non-admitted `test/lib/`** — tests may use only a few sanctioned
//     helpers; everything else in `test/lib/` is infra (the audit itself, the
//     searcher/indexer, container lifecycle, backends, …) and must not be
//     imported from a `*.test.ts`. This arm applies to the cells of the matrix
//     only; the tests of `test/runners/` and `test/environments/` are built on
//     shared helpers of `test/lib/` and are checked by the `src/` arm alone.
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

// The module of the testing module and of its files, relative to `src/`.
const TESTING_MODULE = 'undistributed/testing/'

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

// The tests whose subject is the module structure itself, exempt from the `src/` arm, each with its reason.
const SRC_STRUCTURE_FILES: ReadonlyArray<{ pattern: RegExp, reason: string }> = [
    {
        // It compares each name of the public paths with the binding of the module that declares it (`root.Table`
        // with the internal `Table`), to prove the path re-exports that very binding.
        pattern: /^test\/db\/[^/]+\/[^/]+\/[^/]+\/types\.public-surface\.test\.ts$/,
        reason: 'compares the public paths with the modules that declare their names',
    },
]

// The few `test/lib/` files a `*.test.ts` of the matrix may import (paths relative to `test/lib/`). Everything else
// under `test/lib/` is infrastructure.
const ADMITTED_TEST_LIB = new Set(['testRunner.js', 'assertType.js', 'queryIntrospection.js'])

export interface NonPublicApiOptions {
    // Check only the `src/` arm: the tests of `test/runners/`, `test/environments/` and `types.negative/`.
    srcOnly?: boolean | undefined
}

export function checkNonPublicApi(sf: ts.SourceFile, file: string, options: NonPublicApiOptions = {}): Finding[] {
    const out: Finding[] = []
    const relFile = file.startsWith(ROOT) ? file.slice(ROOT.length) : file
    const srcExempt = SRC_STRUCTURE_FILES.some(f => f.pattern.test(relFile))
    const visit = (n: ts.Node): void => {
        const spec = importSpecifierOf(n)
        if (spec !== undefined && spec.startsWith('.')) {
            const abs = resolve(dirname(file), spec)
            const message = abs.startsWith(SRC + '/')
                ? (srcExempt ? undefined : classifySrc(abs.slice(SRC.length + 1).replace(/\.js$/, ''), n))
                : (options.srcOnly ? undefined : classifyTestLib(abs))
            if (message) out.push({ rule: 'non-public-api', file, line: lineOf(sf, n), message })
        }
        ts.forEachChild(n, visit)
    }
    visit(sf)
    return out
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

function classifySrc(mod: string, n: ts.Node): string | undefined {
    if (PUBLIC_ENTRIES.has(mod)) return undefined
    if (mod.startsWith(TESTING_MODULE)) {
        const names = importedNamesOf(n)
        if (names === undefined) {
            return `imports \`src/${mod}\` without naming what it takes — import from the testing module only by name (\`import { a } from …\`, or a destructured \`const { a } = await import(…)\`), so each name can be checked against the public paths`
        }
        const publicNames = names.filter(name => PUBLIC_NAMES.has(name))
        if (publicNames.length > 0) {
            return `imports ${publicNames.map(name => `\`${name}\``).join(', ')} from the testing module \`src/${mod}\`, but a path of the package exports it — import it from that entry (\`src/exports/v2/…\`); the testing module is only for the names no entry of the package.json \`exports\` exports`
        }
        return undefined
    }
    return `imports \`src/${mod}\`, not an entry of the package.json \`exports\` — import a public name from its entry (\`src/exports/v2/…\`), never from the module that entry re-exports from, and an internal name a test needs from the testing module \`src/undistributed/testing/\`. If the public API can't do what the test needs, the gap belongs in the library, not behind a relative import`
}

// The names an import takes from its module (the name in the module, not the local alias), or undefined when they
// can't be read.
function importedNamesOf(n: ts.Node): string[] | undefined {
    if (ts.isImportDeclaration(n)) {
        const clause = n.importClause
        if (!clause) return []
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
