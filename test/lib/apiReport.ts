// The report of the public API: what each path of the package exports, with its declaration as the published .d.ts
// write it, in api/v2.api.md for the paths of version 2. `bun run api:report` writes it (scripts/api-report.sh; tsx
// under Node), `--check` fails when it differs. Why and how to read it: MAINTAINING.md § The public API.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import * as ts from 'typescript/ast'
import type { SourceFile } from 'typescript/ast'
import type { API } from 'typescript/async'
import { openTsApi, parseSourceText } from './tsApi.js'

const root = resolve(import.meta.dirname, '../..')

/**
 * Where a name of a module comes from: a declaration of that module, or another module. `typeOnly` when it is imported
 * or exported with `type` (`import type`, `export { type X }`), so it can't be used as a value
 */
type Binding =
    | { kind: 'local'; name: string; typeOnly: boolean }
    | { kind: 'module'; module: string; name: string; typeOnly: boolean }
    | { kind: 'namespace'; module: string }

interface ModuleInfo {
    sf: SourceFile
    /** The statements that declare each name, in order (overloads, merged declarations) */
    declarations: Map<string, ts.Statement[]>
    /** The names a module imports */
    imports: Map<string, Binding>
    /** The names a module exports, by their exported name */
    exports: Map<string, Binding>
}

interface Resolved {
    file: string
    name: string
    statements: ts.Statement[]
    /** Some import or export on the way to the declaration is type only */
    typeOnly: boolean
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
    return ts.canHaveModifiers(node) && (node.getModifiers()?.some((m) => m.kind === kind) ?? false)
}

function hasExport(st: ts.Statement): boolean {
    return hasModifier(st, ts.SyntaxKind.ExportKeyword)
}

function declaredNames(st: ts.Statement): string[] {
    if (
        (ts.isClassDeclaration(st) ||
            ts.isInterfaceDeclaration(st) ||
            ts.isTypeAliasDeclaration(st) ||
            ts.isFunctionDeclaration(st) ||
            ts.isEnumDeclaration(st) ||
            ts.isModuleDeclaration(st)) &&
        st.name &&
        ts.isIdentifier(st.name)
    ) {
        return [st.name.text]
    }
    if (ts.isVariableStatement(st)) {
        return st.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : []))
    }
    return []
}

class Modules {
    private readonly cache = new Map<string, Promise<ModuleInfo>>()

    constructor(private readonly api: API) {}

    get(file: string): Promise<ModuleInfo> {
        let info = this.cache.get(file)
        if (!info) {
            info = this.read(file)
            this.cache.set(file, info)
        }
        return info
    }

    private async read(file: string): Promise<ModuleInfo> {
        const sf = await parseSourceText(this.api, file, readFileSync(file, 'utf8'))
        const declarations = new Map<string, ts.Statement[]>()
        const imports = new Map<string, Binding>()
        const exports = new Map<string, Binding>()
        const target = (specifier: ts.Expression) => {
            if (!ts.isStringLiteral(specifier)) throw new Error(`${file}: a module specifier that isn't a string`)
            return resolve(dirname(file), specifier.text.replace(/\.js$/, '.d.ts'))
        }
        for (const st of sf.statements) {
            for (const name of declaredNames(st)) {
                declarations.set(name, [...(declarations.get(name) ?? []), st])
                if (hasExport(st)) exports.set(name, { kind: 'local', name, typeOnly: false })
            }
            if (ts.isImportDeclaration(st) && st.importClause) {
                const module = target(st.moduleSpecifier)
                const bindings = st.importClause.namedBindings
                const typeOnly = st.importClause.phaseModifier === ts.SyntaxKind.TypeKeyword
                if (st.importClause.name) imports.set(st.importClause.name.text, { kind: 'module', module, name: 'default', typeOnly })
                if (bindings && ts.isNamespaceImport(bindings)) imports.set(bindings.name.text, { kind: 'namespace', module })
                if (bindings && ts.isNamedImports(bindings)) {
                    for (const el of bindings.elements) {
                        imports.set(el.name.text, { kind: 'module', module, name: (el.propertyName ?? el.name).text, typeOnly: typeOnly || el.isTypeOnly })
                    }
                }
            }
            if (ts.isExportDeclaration(st) && st.exportClause && ts.isNamedExports(st.exportClause)) {
                for (const el of st.exportClause.elements) {
                    const name = (el.propertyName ?? el.name).text
                    const typeOnly = st.isTypeOnly || el.isTypeOnly
                    exports.set(
                        el.name.text,
                        st.moduleSpecifier ? { kind: 'module', module: target(st.moduleSpecifier), name, typeOnly } : { kind: 'local', name, typeOnly },
                    )
                }
            } else if (ts.isExportDeclaration(st)) {
                throw new Error(`${file}: an export * the report doesn't follow: ${sf.text.slice(st.getStart(sf), st.end)}`)
            } else if (ts.isExportAssignment(st) || (hasExport(st) && hasModifier(st, ts.SyntaxKind.DefaultKeyword))) {
                throw new Error(`${file}: an export = or export default the report doesn't follow: ${sf.text.slice(st.getStart(sf), st.end)}`)
            }
        }
        return { sf, declarations, imports, exports }
    }

    /** The declaration a name of a module stands for, following imports and re-exports */
    async resolveLocal(file: string, name: string, typeOnly = false): Promise<Resolved | undefined> {
        const info = await this.get(file)
        const statements = info.declarations.get(name)
        if (statements) return { file, name, statements, typeOnly }
        const imported = info.imports.get(name)
        if (imported?.kind === 'module') return this.resolveExport(imported.module, imported.name, typeOnly || imported.typeOnly)
        return undefined
    }

    async resolveExport(file: string, name: string, typeOnly = false): Promise<Resolved | undefined> {
        const binding = (await this.get(file)).exports.get(name)
        if (!binding) return undefined
        if (binding.kind === 'local') return this.resolveLocal(file, binding.name, typeOnly || binding.typeOnly)
        if (binding.kind === 'module') return this.resolveExport(binding.module, binding.name, typeOnly || binding.typeOnly)
        return undefined
    }
}

/** A member a user can't reach: `private`, or a name `#…` */
function isPrivateMember(member: ts.ClassElement): boolean {
    const name = ts.getNameOfDeclaration(member)
    return hasModifier(member, ts.SyntaxKind.PrivateKeyword) || (name !== undefined && ts.isPrivateIdentifier(name))
}

/** The text of a declaration without its comments, and without the private members, which a user can't reach */
function declarationText(sf: SourceFile, st: ts.Statement): string {
    let text = ''
    let at = st.getStart(sf)
    if (ts.isClassDeclaration(st)) {
        for (const member of st.members) {
            if (!isPrivateMember(member)) continue
            text += sf.text.slice(at, member.getStart(sf))
            at = member.end
        }
    }
    text += sf.text.slice(at, st.end)
    return text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/^\s*\n/gm, '')
        .trimEnd()
}

/** The names of the classes and interfaces a class or an interface extends or implements */
function baseNames(st: ts.Statement): string[] {
    if (!(ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st)) || !st.heritageClauses) return []
    const names: string[] = []
    for (const clause of st.heritageClauses) {
        for (const t of clause.types as readonly ts.Node[]) {
            if (ts.isExpressionWithTypeArguments(t) && ts.isIdentifier(t.expression)) names.push(t.expression.text)
            else if (ts.isTypeReferenceNode(t) && ts.isIdentifier(t.typeName)) names.push(t.typeName.text)
        }
    }
    return names
}

/** Whether a declaration is also a value (a class, a function, a variable, an enum or a namespace), not only a type */
function declaresValue(st: ts.Statement): boolean {
    return ts.isClassDeclaration(st) || ts.isFunctionDeclaration(st) || ts.isVariableStatement(st) || ts.isEnumDeclaration(st) || ts.isModuleDeclaration(st)
}

/** Code units, as `.sort()` without a function: the same order on every runtime and locale */
function byCodeUnits(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0
}

const idOf = (resolved: Resolved) => resolved.file + '#' + resolved.name

interface Section {
    path: string
    entries: { exported: string; resolved: Resolved }[]
}

/** The paths of the package whose declarations are in src/exports/v2, in the order of package.json */
function exportPaths(declarationsDir: string): { path: string; file: string }[] {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports: Record<string, { types?: string } | string> }
    const paths: { path: string; file: string }[] = []
    for (const [key, target] of Object.entries(pkg.exports)) {
        const types = typeof target === 'string' ? undefined : target.types
        if (key.includes('*') || !types?.startsWith('./exports/v2/')) continue
        paths.push({ path: 'ts-sql-query' + key.slice(1), file: join(declarationsDir, types) })
    }
    return paths
}

async function readSections(modules: Modules, paths: { path: string; file: string }[]): Promise<Section[]> {
    const sections: Section[] = []
    for (const { path, file } of paths) {
        const info = await modules.get(file)
        const entries: Section['entries'] = []
        for (const exported of [...info.exports.keys()].sort()) {
            const resolved = await modules.resolveExport(file, exported)
            if (!resolved) throw new Error(`${path}: ${exported} doesn't resolve to a declaration`)
            entries.push({ exported, resolved })
        }
        sections.push({ path, entries })
    }
    return sections
}

/**
 * The classes and interfaces that the declarations of `from` extend, directly or through others, and that aren't in
 * `known`, ordered by name. Each one found is added to `known`.
 */
async function basesOf(modules: Modules, from: Resolved[], known: Set<string>): Promise<Resolved[]> {
    const bases: Resolved[] = []
    const pending: { file: string; name: string }[] = []
    for (const resolved of from) for (const st of resolved.statements) for (const base of baseNames(st)) pending.push({ file: resolved.file, name: base })
    while (pending.length) {
        const { file, name } = pending.shift()!
        const resolved = await modules.resolveLocal(file, name)
        if (!resolved || known.has(idOf(resolved))) continue
        known.add(idOf(resolved))
        bases.push(resolved)
        for (const st of resolved.statements) for (const base of baseNames(st)) pending.push({ file: resolved.file, name: base })
    }
    return bases.sort((a, b) => byCodeUnits(a.name + a.file, b.name + b.file))
}

async function buildReport(api: API, declarationsDir: string): Promise<{ file: string; text: string }> {
    const modules = new Modules(api)
    const rel = (file: string) => relative(declarationsDir, file).replace(/\.d\.ts$/, '')
    const render = async (lines: string[], heading: string, resolved: Resolved) => {
        const { sf } = await modules.get(resolved.file)
        lines.push(heading, '', '```ts', ...resolved.statements.map((st) => declarationText(sf, st)), '```', '')
    }
    const aliasOf = (exported: string, resolved: Resolved) => (exported === resolved.name ? '' : ` (${resolved.name})`)
    // A value exported with `type` can't be used as a value (`new X()`, `X.y`): the heading says so, or the change
    // from `export { X }` to `export { type X }` wouldn't show
    const typeOnlyOf = (resolved: Resolved) => (resolved.typeOnly && resolved.statements.some(declaresValue) ? ' (type)' : '')

    const v2 = await readSections(modules, exportPaths(declarationsDir))
    const known = new Set(v2.flatMap((section) => section.entries.map((entry) => idOf(entry.resolved))))
    const v2Bases = await basesOf(
        modules,
        v2.flatMap((section) => section.entries.map((entry) => entry.resolved)),
        known,
    )
    const v2Lines: string[] = [
        '# The public API of ts-sql-query, version 2',
        '',
        'Generated by `bun run api:report` from the declarations the build publishes; with `--check` it fails when',
        'it differs. Do not edit it by hand. Each path of the package, each name it exports with its declaration',
        '(without comments nor private members), and, at the end, the classes and interfaces that a public one extends',
        'without being public itself. The types a declaration names are not expanded: the intermediate types are not a',
        'commitment of the library. A change here is a change the users see: see MAINTAINING.md § The public API.',
        '',
    ]
    for (const { path, entries } of v2) {
        v2Lines.push(`## \`${path}\``, '')
        for (const { exported, resolved } of entries)
            await render(v2Lines, `### ${exported}${aliasOf(exported, resolved)}${typeOnlyOf(resolved)} — ${rel(resolved.file)}`, resolved)
    }
    if (v2Bases.length) v2Lines.push('## Bases of the public classes and interfaces', '')
    for (const resolved of v2Bases) await render(v2Lines, `### ${resolved.name} — ${rel(resolved.file)}`, resolved)

    return { file: 'api/v2.api.md', text: v2Lines.join('\n') }
}

/** False when --check finds a difference */
async function main(): Promise<boolean> {
    const check = process.argv.includes('--check')
    const started = Date.now()
    const declarationsDir = mkdtempSync(join(tmpdir(), 'ts-sql-query-api-'))
    const api = await openTsApi()
    try {
        // The declarations the build publishes, written by the compiler the users have (tsgo), apart from dist/
        execFileSync(join(root, 'node_modules/.bin/tsc'), ['-p', join(root, 'tsconfig.build.json'), '--emitDeclarationOnly', '--outDir', declarationsDir], {
            stdio: 'inherit',
        })
        const { file, text } = await buildReport(api, declarationsDir)
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        if (check) {
            let saved = ''
            try {
                saved = readFileSync(join(root, file), 'utf8')
            } catch {
                // No report yet: it differs
            }
            if (saved !== text) {
                console.error(
                    `${file} differs from the public API of the code (${seconds}s): the public API changed. Run \`bun run api:report\`, read the diff, and give the change its changelog entry or ask the maintainer (MAINTAINING.md § The public API).`,
                )
                return false
            }
            console.log(`${file} matches the public API (${seconds}s)`)
        } else {
            writeFileSync(join(root, file), text)
            console.log(`${file} written (${seconds}s)`)
        }
        return true
    } finally {
        await api.close()
        rmSync(declarationsDir, { recursive: true, force: true })
    }
}

if (!(await main())) process.exit(1)
