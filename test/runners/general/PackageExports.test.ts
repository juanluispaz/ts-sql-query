// The paths a user imports from are the files of src/exports, which only re-export: src/exports/v2 has the paths of
// version 2, by what they offer (the root for every database, one path per database and one per driver of each
// database), and src/exports/v1 the paths of version 1, kept so its code keeps compiling, each name marked deprecated
// with the path of version 2; a path of version 1 also defines, deprecated, the functions and classes version 2 dropped. The exports map of package.json lists exactly those files, a name is exported by only one
// path of version 2 (a driver that serves MySQL and MariaDB is under both), and every import of the documentation is
// of a path and a name the package exports.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import * as ts from 'typescript/ast'
import type { SourceFile } from 'typescript/ast'
import { afterAll, describe, expect, test } from '../../lib/testRunner.js'
import { closeSharedTsApi, parseSourceFiles, sharedTsApi } from '../../lib/tsApi.js'

const root = resolve(import.meta.dirname, '../../..')
const exportsDir = join(root, 'src/exports')

interface Specifier {
    /** The name in the module it comes from */
    name: string
    /** The name it is exported with */
    exported: string
    /** The module it comes from, relative to src, without extension */
    from: string
    /** The text after `@deprecated` in its JSDoc, `undefined` when it isn't deprecated */
    deprecated: string | undefined
}

function filesOf(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? filesOf(path) : path.endsWith('.ts') ? [path] : []
    })
}

/**
 * The re-exports of an entry file, read by the parser, whatever its layout: `export { ... } from '...'`, the only
 * statements an entry has; a path of version 1 can also define the functions, classes, interfaces and types version 2
 * dropped, each one deprecated, with the imports and the helpers (types, constants and functions not exported) they need
 */
function specifiersOf(file: string, sf: SourceFile): Specifier[] {
    const text = sf.text
    const isV1 = file.startsWith(join(exportsDir, 'v1') + '/')
    const self = relative(join(root, 'src'), file).replace(/\.ts$/, '')
    const deprecatedText = (node: ts.Node) => {
        const tag = /\/\*\*(?:(?!\*\/)[\s\S])*?@deprecated((?:(?!\*\/)[\s\S])*)\*\//.exec(text.slice(node.pos, node.getStart(sf)))
        return tag ? tag[1]!.replace(/\s*\n\s*\*\s*/g, ' ').trim() : undefined
    }
    const result: Specifier[] = []
    const unexpected: string[] = []
    for (const st of sf.statements) {
        if (
            ts.isExportDeclaration(st) &&
            st.exportClause &&
            ts.isNamedExports(st.exportClause) &&
            st.moduleSpecifier &&
            ts.isStringLiteral(st.moduleSpecifier)
        ) {
            const from = relative(join(root, 'src'), resolve(dirname(file), st.moduleSpecifier.text)).replace(/\.js$/, '')
            for (const el of st.exportClause.elements) {
                const name = (el.propertyName ?? el.name).text
                result.push({ name, exported: el.name.text, from, deprecated: deprecatedText(el) })
            }
            continue
        }
        if (isV1) {
            if (ts.isImportDeclaration(st)) {
                continue
            }
            const exported = ts.canHaveModifiers(st) && (st.getModifiers()?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false)
            if (
                exported &&
                (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isTypeAliasDeclaration(st)) &&
                st.name
            ) {
                result.push({ name: st.name.text, exported: st.name.text, from: self, deprecated: deprecatedText(st) })
                continue
            }
            if (!exported && (ts.isTypeAliasDeclaration(st) || ts.isVariableStatement(st) || ts.isFunctionDeclaration(st))) {
                continue
            }
        }
        unexpected.push(text.slice(st.getStart(sf), st.end))
    }
    // Nothing else
    expect({ file: relative(root, file), unexpected }).toEqual({ file: relative(root, file), unexpected: [] })
    return result
}

/** The names version 2 keeps, changed so that the code of version 1 no longer compiles with them: version 1 has its form */
const changedInVersion2 = ['DynamicCondition']
/** The names version 2 dropped with nothing to use instead: their deprecation says why */
const droppedWithoutReplacement = ['IDEncrypter', 'isValidEncryptedID']

const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports: Record<string, { types: string; default: string }> }
const entryPaths = Object.keys(packageJson.exports).filter((key) => key !== './package.json' && key !== './__UNSUPPORTED__/*')
/** The entry file in src of a path of the exports map */
const sourceOf = (key: string) => join(root, 'src', packageJson.exports[key]!.default.replace(/\.js$/, '.ts'))
/** The key of the exports map of a path a user imports: `ts-sql-query/postgresql` is `./postgresql` */
const packagePathKey = (path: string) => '.' + path.slice('ts-sql-query'.length)
const v2Entries = entryPaths.filter((key) => sourceOf(key).startsWith(join(exportsDir, 'v2') + '/'))
const v1Entries = entryPaths.filter((key) => sourceOf(key).startsWith(join(exportsDir, 'v1') + '/'))
afterAll(closeSharedTsApi)

const parsed = await parseSourceFiles(await sharedTsApi(), entryPaths.map(sourceOf))
const specifiers = new Map(entryPaths.map((key, i) => [key, specifiersOf(sourceOf(key), parsed[i]!)]))

describe('The exports of the package', () => {
    test('the-exports-map-lists-exactly-the-files-of-src-exports', () => {
        for (const key of entryPaths) {
            const entry = packageJson.exports[key]!
            expect(entry.types).toBe(entry.default.replace(/\.js$/, '.d.ts'))
        }
        expect(entryPaths.map(sourceOf).sort()).toEqual(filesOf(exportsDir).sort())
        expect(v2Entries.length + v1Entries.length).toBe(entryPaths.length)
    })

    test('a-name-is-exported-by-only-one-path-of-version-2', () => {
        // The same driver for MySQL and for MariaDB
        const sameDriver = (a: string, b: string) => a.replace(/^\.\/mariadb\//, './mysql/') === b.replace(/^\.\/mariadb\//, './mysql/')
        const pathsOf = new Map<string, string[]>()
        for (const key of v2Entries) {
            for (const spec of specifiers.get(key)!) {
                const id = spec.from + '#' + spec.name
                pathsOf.set(id, [...(pathsOf.get(id) ?? []), key])
            }
        }
        const repeated = [...pathsOf].filter(([, keys]) => keys.length > 1 && !(keys.length === 2 && sameDriver(keys[0]!, keys[1]!)))
        expect(repeated).toEqual([])
    })

    test('a-path-of-version-2-is-not-deprecated-and-each-name-of-version-1-is', () => {
        for (const key of v2Entries) {
            expect(
                specifiers
                    .get(key)!
                    .filter((spec) => spec.deprecated !== undefined)
                    .map((spec) => spec.exported),
            ).toEqual([])
        }
        for (const key of v1Entries) {
            for (const spec of specifiers.get(key)!) {
                // A re-export of a path of version 2 says where to import it from, and under an old name, the name to
                // use and where from; a name defined in version 1, what to use instead (why, for a name dropped with
                // nothing to use instead); and every path it names exists
                const text = spec.deprecated ?? ''
                const paths = [...text.matchAll(/'(ts-sql-query[^']*)'/g)].map((m) => m[1]!)
                const reexported = spec.from.startsWith('exports/v2/')
                const says = reexported
                    ? spec.name === spec.exported
                        ? /^Import it from 'ts-sql-query[^']*'$/.test(text)
                        : text.startsWith(`Use ${spec.name}, imported from 'ts-sql-query`)
                    : droppedWithoutReplacement.includes(spec.exported)
                      ? text.length > 0
                      : /^Use \S/.test(text)
                expect({ key, name: spec.exported, says, pathsExist: paths.every((path) => entryPaths.includes(packagePathKey(path))) }).toEqual({
                    key,
                    name: spec.exported,
                    says: true,
                    pathsExist: true,
                })
                if (reexported) {
                    // It comes from a path of version 2, so it is the same object or type, and the path it names is
                    // the one that exports it
                    const v2Key = v2Entries.find((v2) => sourceOf(v2) === join(root, 'src', spec.from + '.ts'))!
                    expect(specifiers.get(v2Key)!.some((v2) => v2.exported === spec.name)).toBe(true)
                    if (says) expect({ key, name: spec.exported, path: packagePathKey(paths[0]!) }).toEqual({ key, name: spec.exported, path: v2Key })
                } else {
                    // A name version 2 dropped, kept for the code of version 1: no path of version 2 exports it; or one
                    // version 2 changed so that the code of version 1 no longer compiles with it, with its form of
                    // version 1
                    const inVersion2 = v2Entries.some((v2) => specifiers.get(v2)!.some((v2Spec) => v2Spec.exported === spec.exported))
                    expect({ key, name: spec.exported, inVersion2 }).toEqual({
                        key,
                        name: spec.exported,
                        inVersion2: changedInVersion2.includes(spec.exported),
                    })
                }
            }
        }
    })

    test('each-import-of-the-documentation-is-of-a-path-and-a-name-the-package-exports', () => {
        const docs = readdirRecursive(join(root, 'docs')).filter((file) => file.endsWith('.md'))
        const missing: string[] = []
        for (const file of docs) {
            const text = readFileSync(file, 'utf8')
            const imports = /import\s+(type\s+)?\{([^}]*)\}\s+from\s+['"](ts-sql-query(?:\/[^'"]*)?)['"]/g
            let match: RegExpExecArray | null
            while ((match = imports.exec(text)) !== null) {
                const key = match[3] === 'ts-sql-query' ? '.' : './' + match[3]!.slice('ts-sql-query/'.length)
                const where = relative(root, file) + ': ' + match[3]
                if (key.startsWith('./__UNSUPPORTED__/')) {
                    continue
                }
                const entry = specifiers.get(key)
                if (!entry) {
                    missing.push(where)
                    continue
                }
                for (const name of match[2]!
                    .split(',')
                    .map((n) =>
                        n
                            .trim()
                            .replace(/^type\s+/, '')
                            .replace(/\s+as\s+\w+$/, ''),
                    )
                    .filter((n) => n)) {
                    if (!entry.some((spec) => spec.exported === name)) {
                        missing.push(where + ' { ' + name + ' }')
                    }
                }
            }
        }
        expect(missing).toEqual([])
    })
})

function readdirRecursive(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? readdirRecursive(path) : [path]
    })
}
