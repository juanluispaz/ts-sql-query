// No recursive types in the library (CLAUDE.md, "No recursive types in the library"): a type that walks a structure is
// written with numbered levels, as in src/complexProjections/. This test reads every type alias and interface of src/
// (but src/undistributed/, not distributed) and fails on a type alias that refers to itself, directly or through other
// aliases, and on an alias that walks a structure (maps its keys, takes a part of it with T[K] or infer, or builds a
// template literal) and refers to itself through an interface, unless it is one of the exceptions below with its
// reason; a test fails when an exception is no longer needed. A reference is followed by its name, through an import,
// a namespace imported (m.T) or import('./m.js').T. What it doesn't see: a cycle of interfaces only (the fluent API,
// whose methods return themselves or a sibling, by design), a cycle through an interface whose aliases walk nothing
// (a conditional over the state of a statement), and a reference the compiler resolves otherwise (a re-export, a type
// of a value with typeof).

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

/** `<file of src/>:<name>` of a type alias or an interface */
type AliasKey = string

interface FileTypes {
    readonly aliases: Map<string, ts.TypeAliasDeclaration>
    readonly interfaces: Map<string, ts.InterfaceDeclaration[]>
    /** A name imported from a module of src/: the module and the name there */
    readonly imports: Map<string, { readonly file: string, readonly name: string }>
    /** A namespace imported from a module of src/ (`import * as m`): the module */
    readonly namespaces: Map<string, string>
}

function resolvedFile(file: string, specifier: string): string {
    return relative(ROOT, normalize(join(dirname(join(ROOT, file)), specifier.replace(/\.js$/, '.ts'))))
}

function typesOf(file: string, source: ts.SourceFile): FileTypes {
    const aliases = new Map<string, ts.TypeAliasDeclaration>()
    const interfaces = new Map<string, ts.InterfaceDeclaration[]>()
    const imports = new Map<string, { file: string, name: string }>()
    const namespaces = new Map<string, string>()
    for (const statement of source.statements) {
        if (ts.isTypeAliasDeclaration(statement)) {
            aliases.set(statement.name.text, statement)
        } else if (ts.isInterfaceDeclaration(statement)) {
            // An interface may be declared in several pieces that merge
            interfaces.set(statement.name.text, [...interfaces.get(statement.name.text) ?? [], statement])
        } else if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text.startsWith('.')) {
            const target = resolvedFile(file, statement.moduleSpecifier.text)
            const bindings = statement.importClause?.namedBindings
            if (bindings && ts.isNamedImports(bindings)) {
                for (const element of bindings.elements) {
                    imports.set(element.name.text, { file: target, name: (element.propertyName ?? element.name).text })
                }
            } else if (bindings && ts.isNamespaceImport(bindings)) {
                namespaces.set(bindings.name.text, target)
            }
        }
    }
    return { aliases, interfaces, imports, namespaces }
}

/** A type named in a declaration: by its name, in a namespace imported (`m.T`), or in a module (`import('./m.js').T`) */
interface Reference {
    readonly name: string
    readonly namespace?: string | undefined
    readonly file?: string | undefined
}

/** The types a declaration refers to: in its type parameters, its body, and what an interface extends */
function referencesOf(file: string, declarations: readonly (ts.TypeAliasDeclaration | ts.InterfaceDeclaration)[]): Reference[] {
    const references: Reference[] = []
    const named = (name: ts.Node): void => {
        if (ts.isIdentifier(name)) {
            references.push({ name: name.text })
        } else if (ts.isQualifiedName(name) && ts.isIdentifier(name.left)) {
            references.push({ name: name.right.text, namespace: name.left.text })
        } else if (ts.isPropertyAccessExpression(name) && ts.isIdentifier(name.expression)) {
            references.push({ name: name.name.text, namespace: name.expression.text })
        }
    }
    const visit = (node: ts.Node): void => {
        if (ts.isTypeReferenceNode(node)) {
            named(node.typeName)
        } else if (ts.isExpressionWithTypeArguments(node)) {
            named(node.expression)
        } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)
            && node.argument.literal.text.startsWith('.') && node.qualifier && ts.isIdentifier(node.qualifier)) {
            references.push({ name: node.qualifier.text, file: resolvedFile(file, node.argument.literal.text) })
        }
        node.forEachChild(visit)
    }
    for (const declaration of declarations) {
        declaration.forEachChild(visit)
    }
    return references
}

/**
 * Whether the alias walks a structure: it maps its keys, takes a part of it (`T[K]`, an `infer`), or builds a
 * template literal. A conditional over the state of a statement (`FROM extends 'several using'`), as the fluent API
 * chooses its methods with, walks nothing
 */
function walksAStructure(alias: ts.TypeAliasDeclaration): boolean {
    let walks = false
    const visit = (node: ts.Node): void => {
        // `X[typeof source]` reads a mark of the type, not a part of a structure
        const isPart = ts.isIndexedAccessTypeNode(node) && !ts.isTypeQueryNode(node.indexType)
        if (ts.isMappedTypeNode(node) || isPart || ts.isInferTypeNode(node) || ts.isTemplateLiteralTypeNode(node)) {
            walks = true
            return
        }
        node.forEachChild(visit)
    }
    visit(alias.type)
    return walks
}

/** The references between the type aliases only */
let aliasEdges = new Map<AliasKey, AliasKey[]>()
/** The references between the type aliases and the interfaces */
let edges = new Map<AliasKey, AliasKey[]>()
/** The type aliases that walk a structure */
let walking = new Set<AliasKey>()
/** The interfaces */
let interfaceKeys = new Set<AliasKey>()

/** The groups of declarations that refer to each other in a cycle (Tarjan's strongly connected components) */
function cyclesOf(graph: ReadonlyMap<AliasKey, readonly AliasKey[]>): AliasKey[][] {
    const index = new Map<AliasKey, number>()
    const low = new Map<AliasKey, number>()
    const stack: AliasKey[] = []
    const onStack = new Set<AliasKey>()
    const result: AliasKey[][] = []
    let counter = 0
    const connect = (key: AliasKey): void => {
        index.set(key, counter)
        low.set(key, counter)
        counter++
        stack.push(key)
        onStack.add(key)
        for (const next of graph.get(key) ?? []) {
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
            if (component.length > 1 || (graph.get(key) ?? []).includes(key)) {
                result.push(component)
            }
        }
    }
    for (const key of graph.keys()) {
        if (!index.has(key)) {
            connect(key)
        }
    }
    return result
}

/** The aliases that are part of a cycle of references among aliases */
function recursiveAliases(): AliasKey[] {
    return cyclesOf(aliasEdges).flat().sort()
}

/**
 * The aliases that walk a structure and are part of a cycle that passes through an interface. A cycle of interfaces
 * only (the fluent API, whose methods return themselves or a sibling), or with aliases that walk nothing, doesn't count
 */
function walkingAliasesInCyclesThroughInterfaces(): AliasKey[] {
    const result: AliasKey[] = []
    for (const component of cyclesOf(edges)) {
        if (component.some(key => interfaceKeys.has(key))) {
            result.push(...component.filter(key => walking.has(key)))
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
        const declared = (file: string, name: string): 'alias' | 'interface' | undefined => {
            const of = types.get(file)
            return of?.aliases.has(name) ? 'alias' : of?.interfaces.has(name) ? 'interface' : undefined
        }
        /** The declaration a reference of the file names, of src/ */
        const resolve = (file: string, reference: Reference): AliasKey | undefined => {
            const { aliases, interfaces, imports, namespaces } = types.get(file)!
            if (reference.file !== undefined) {
                return declared(reference.file, reference.name) ? reference.file + ':' + reference.name : undefined
            }
            if (reference.namespace !== undefined) {
                const target = namespaces.get(reference.namespace)
                return target !== undefined && declared(target, reference.name) ? target + ':' + reference.name : undefined
            }
            if (aliases.has(reference.name) || interfaces.has(reference.name)) {
                return file + ':' + reference.name
            }
            const imported = imports.get(reference.name)
            return imported && declared(imported.file, imported.name) ? imported.file + ':' + imported.name : undefined
        }
        aliasEdges = new Map()
        edges = new Map()
        walking = new Set()
        interfaceKeys = new Set()
        for (const [file, { aliases, interfaces }] of types) {
            const add = (name: string, declarations: readonly (ts.TypeAliasDeclaration | ts.InterfaceDeclaration)[], isAlias: boolean): void => {
                const key = file + ':' + name
                const targets = new Set<AliasKey>()
                for (const reference of referencesOf(file, declarations)) {
                    const target = resolve(file, reference)
                    if (target !== undefined) {
                        targets.add(target)
                    }
                }
                edges.set(key, [...targets])
                if (isAlias) {
                    aliasEdges.set(key, [...targets].filter(target => declared(target.slice(0, target.lastIndexOf(':')), target.slice(target.lastIndexOf(':') + 1)) === 'alias'))
                } else {
                    interfaceKeys.add(key)
                }
            }
            for (const [name, alias] of aliases) {
                add(name, [alias], true)
                if (walksAStructure(alias)) {
                    walking.add(file + ':' + name)
                }
            }
            for (const [name, declarations] of interfaces) {
                add(name, declarations, false)
            }
        }
    }, 60_000)

    test('no-type-alias-refers-to-itself', () => {
        expect(recursiveAliases().filter(key => EXCEPTIONS[key] === undefined)).toEqual([])
    })

    test('no-type-alias-that-walks-a-structure-refers-to-itself-through-an-interface', () => {
        expect(walkingAliasesInCyclesThroughInterfaces().filter(key => EXCEPTIONS[key] === undefined)).toEqual([])
    })

    test('every-exception-is-still-needed', () => {
        const recursive = new Set([...recursiveAliases(), ...walkingAliasesInCyclesThroughInterfaces()])
        expect(Object.keys(EXCEPTIONS).filter(key => !recursive.has(key))).toEqual([])
    })

    test('the-aliases-and-their-references-are-read', () => {
        // The checks above would pass on nothing if the reading broke: the numbered levels of a projection refer to the
        // next level, of the same file
        expect(aliasEdges.size).toBeGreaterThan(500)
        const levels = [...aliasEdges.entries()].filter(([key]) => key.startsWith('src/complexProjections/'))
        expect(levels.some(([key, targets]) => targets.some(target => target !== key && target.startsWith('src/complexProjections/')))).toBe(true)
        // and the interfaces, with what they extend
        expect(interfaceKeys.size).toBeGreaterThan(100)
        expect([...interfaceKeys].some(key => edges.get(key)!.length > 0)).toBe(true)
    })
})
