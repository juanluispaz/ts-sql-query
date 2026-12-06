// No recursive types in the library (CLAUDE.md, "No recursive types in the library"): a type that walks a structure is
// written with numbered levels, as in src/complexProjections/. This test reads every type alias of src/ (but
// src/undistributed/, not distributed) and fails on one that refers to itself, directly or through other aliases,
// unless it is one of the exceptions below with its reason; the last test fails when an exception is no longer needed.
// Interfaces are out of its reach: the interfaces of the fluent API return themselves by design, and no type walks them.
// A cycle that passes through an interface is out of its reach too.

import { execSync } from 'node:child_process'
import { dirname, join, normalize, relative } from 'node:path'
import * as ts from 'typescript/ast'
import { openTsApi, parseSourceFiles } from '../../lib/tsApi.js'
import { beforeAll, describe, expect, test } from '../../lib/testRunner.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))

// The type aliases that refer to themselves and stay, by `<file>:<name>`, each with its reason
const EXCEPTIONS: Readonly<Record<string, string>> = {
    'src/sqlBuilders/SqlBuilder.ts:QueryColumns': 'an internal shape filled from types already bounded: no type walks it',
    'src/typeSystem/valueSource.ts:AggregatedArrayColumnsObject': 'an internal shape filled from types already bounded: no type walks it',
}

/** `<file of src/>:<name>` of a type alias */
type AliasKey = string

interface FileTypes {
    readonly aliases: Map<string, ts.TypeAliasDeclaration>
    /** A name imported from a module of src/: the module and the name there */
    readonly imports: Map<string, { readonly file: string, readonly name: string }>
}

function typesOf(file: string, source: ts.SourceFile): FileTypes {
    const aliases = new Map<string, ts.TypeAliasDeclaration>()
    const imports = new Map<string, { file: string, name: string }>()
    for (const statement of source.statements) {
        if (ts.isTypeAliasDeclaration(statement)) {
            aliases.set(statement.name.text, statement)
        } else if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('.')) {
            const target = relative(ROOT, normalize(join(dirname(join(ROOT, file)), statement.moduleSpecifier.text.replace(/\.js$/, '.ts'))))
            const bindings = statement.importClause?.namedBindings
            if (bindings && ts.isNamedImports(bindings)) {
                for (const element of bindings.elements) {
                    imports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text })
                }
            }
        }
    }
    return { aliases, imports }
}

/** The names of the types an alias refers to: in its type parameters and in its body */
function referencedNames(alias: ts.TypeAliasDeclaration): Set<string> {
    const names = new Set<string>()
    const visit = (node: ts.Node): void => {
        if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
            names.add(node.typeName.text)
        }
        node.forEachChild(visit)
    }
    alias.typeParameters?.forEach(visit)
    visit(alias.type)
    return names
}

let edges = new Map<AliasKey, AliasKey[]>()

/** The aliases that are part of a cycle of references (Tarjan's strongly connected components) */
function recursiveAliases(): AliasKey[] {
    const index = new Map<AliasKey, number>()
    const low = new Map<AliasKey, number>()
    const stack: AliasKey[] = []
    const onStack = new Set<AliasKey>()
    const result: AliasKey[] = []
    let counter = 0
    const connect = (key: AliasKey): void => {
        index.set(key, counter)
        low.set(key, counter)
        counter++
        stack.push(key)
        onStack.add(key)
        for (const next of edges.get(key) ?? []) {
            if (!index.has(next)) {
                connect(next)
                low.set(key, Math.min(low.get(key)!, low.get(next)!))
            } else if (onStack.has(next)) {
                low.set(key, Math.min(low.get(key)!, index.get(next)!))
            }
        }
        if (low.get(key) === index.get(key)) {
            const component: AliasKey[] = []
            let member: AliasKey
            do {
                member = stack.pop()!
                onStack.delete(member)
                component.push(member)
            } while (member !== key)
            if (component.length > 1 || (edges.get(key) ?? []).includes(key)) {
                result.push(...component)
            }
        }
    }
    for (const key of edges.keys()) {
        if (!index.has(key)) {
            connect(key)
        }
    }
    return result.sort()
}

describe('The types of the library are not recursive', () => {
    beforeAll(async () => {
        const files = execSync("git ls-files 'src/*.ts'", { cwd: ROOT, encoding: 'utf8' }).split('\n')
            .filter(file => file !== '' && !file.endsWith('.d.ts') && !file.startsWith('src/undistributed/'))
        const api = await openTsApi()
        const sources = await parseSourceFiles(api, files.map(file => join(ROOT, file))).finally(() => api.close())
        const types = new Map<string, FileTypes>()
        for (let i = 0; i < files.length; i++) {
            types.set(files[i]!, typesOf(files[i]!, sources[i]!))
        }
        edges = new Map()
        for (const [file, { aliases, imports }] of types) {
            for (const [name, alias] of aliases) {
                const targets: AliasKey[] = []
                for (const referenced of referencedNames(alias)) {
                    if (aliases.has(referenced)) {
                        targets.push(file + ':' + referenced)
                        continue
                    }
                    const imported = imports.get(referenced)
                    if (imported && types.get(imported.file)?.aliases.has(imported.name)) {
                        targets.push(imported.file + ':' + imported.name)
                    }
                }
                edges.set(file + ':' + name, targets)
            }
        }
    }, 60_000)

    test('no-type-alias-refers-to-itself', () => {
        expect(recursiveAliases().filter(key => EXCEPTIONS[key] === undefined)).toEqual([])
    })

    test('every-exception-is-still-needed', () => {
        const recursive = new Set(recursiveAliases())
        expect(Object.keys(EXCEPTIONS).filter(key => !recursive.has(key))).toEqual([])
    })

    test('the-aliases-and-their-references-are-read', () => {
        // The checks above would pass on nothing if the reading broke: the numbered levels of a projection refer to the
        // next level, of the same file
        expect(edges.size).toBeGreaterThan(500)
        const levels = [...edges.entries()].filter(([key]) => key.startsWith('src/complexProjections/'))
        expect(levels.some(([key, targets]) => targets.some(target => target !== key && target.startsWith('src/complexProjections/')))).toBe(true)
    })
})
