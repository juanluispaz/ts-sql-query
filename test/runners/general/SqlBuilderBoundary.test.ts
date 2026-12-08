// The boundary of the SQL builder (src/sqlBuilders/README.md, "The boundary"; src/CONVENTIONS.md §3.4). Its names have
// no prefix: who calls a member is said by its visibility and, for what other folders call, by the group of the
// interface SqlBuilder it belongs to, named by its consumer. This test reads, with the checker:
// 1. every public member of a class of the SQL builders is a member of the interface SqlBuilder: what isn't is private
//    or protected;
// 2. every member of a group has a reference in the folder of its consumer (a member called, or its name as a literal
//    whose type is a union of names, as the raw fragments of a table name theirs: a text of any value equal to a name
//    is no reference), and the members of SqlBuilderForItsParts
//    none outside src/sqlBuilders/;
// 3. every protected member is overridden in another class of the SQL builders or read from another of their files:
//    otherwise it is private;
// 4. a literal text that names an operation, given to a parameter that receives an operation, is typed (keyof
//    SqlOperation, OperationName), never a text of any value (string, any, unknown, or a union with one of them): so
//    the compiler catches a rename that leaves it behind.

import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { type API, type Checker, type Program, type Type, TypeFlags } from 'typescript/async'
import { openProgram, openTsApi } from '../../lib/tsApi.js'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { ROOT, SRC, modulesIn, srcPath } from '../lib/srcModules.js'

const TSCONFIG = join(ROOT, 'tsconfig.json')
const SQL_BUILDERS = join(SRC, 'sqlBuilders')
const CONTRACT = join(SQL_BUILDERS, 'SqlBuilder.ts')

/** Each group of the interface, by the folders of src/ that consume it (empty: only src/sqlBuilders/) */
const GROUPS: Readonly<Record<string, readonly string[]>> = {
    SqlBuilderForQueryBuilders: ['queryBuilders'],
    SqlBuilderForNodes: ['nodes'],
    SqlBuilderForConnections: ['connections'],
    SqlBuilderWiring: ['connections', 'queryBuilders', 'nodes'],
    SqlBuilderForItsParts: [],
}

/** Whether a literal type is a key picked from a group of the interface: `Pick<SqlBuilderForNodes, 'a' | 'b'>` */
function pickedFromTheInterface(literal: ts.StringLiteral): boolean {
    let current: ts.Node | undefined = literal.parent
    if (!current || !ts.isLiteralTypeNode(current)) {
        return false
    }
    while (current.parent && ts.isUnionTypeNode(current.parent)) {
        current = current.parent
    }
    const reference = current.parent
    if (!reference || !ts.isTypeReferenceNode(reference) || !ts.isIdentifier(reference.typeName) || reference.typeName.text !== 'Pick') {
        return false
    }
    const picked = reference.typeArguments?.[0]
    return (
        !!picked &&
        ts.isTypeReferenceNode(picked) &&
        ts.isIdentifier(picked.typeName) &&
        (picked.typeName.text in GROUPS || picked.typeName.text === 'SqlBuilder')
    )
}

/** Whether a type takes any text: string, any, unknown, or a union with one of them (`string | undefined`) */
async function admitsAnyText(type: Type): Promise<boolean> {
    if (type.flags & (TypeFlags.String | TypeFlags.Any | TypeFlags.Unknown)) {
        return true
    }
    if (type.isUnionType()) {
        for (const constituent of await type.getTypes()) {
            if (constituent.flags & (TypeFlags.String | TypeFlags.Any | TypeFlags.Unknown)) {
                return true
            }
        }
    }
    return false
}

/** Whether a type is a literal text or a union of literal texts (with undefined or null): a name a type gives */
async function isUnionOfLiterals(type: Type): Promise<boolean> {
    if (type.flags & TypeFlags.StringLiteral) {
        return true
    }
    if (!type.isUnionType()) {
        return false
    }
    for (const constituent of await type.getTypes()) {
        if (!(constituent.flags & (TypeFlags.StringLiteral | TypeFlags.Undefined | TypeFlags.Null))) {
            return false
        }
    }
    return true
}

/** The classes of the SQL builders: the classes of src/sqlBuilders/ whose name ends in SqlBuilder or SqlBuilderCore */
function sqlBuilderClassesOf(source: ts.SourceFile): ts.ClassDeclaration[] {
    const result: ts.ClassDeclaration[] = []
    for (const statement of source.statements) {
        if (ts.isClassDeclaration(statement) && statement.name && /SqlBuilder(Core)?$/.test(statement.name.text)) {
            result.push(statement)
        }
    }
    return result
}

function hasModifier(member: ts.ClassElement, kind: ts.SyntaxKind): boolean {
    return (member as { readonly modifiers?: readonly ts.Node[] }).modifiers?.some((modifier) => modifier.kind === kind) ?? false
}

/** The name of a member written as an identifier (not a computed key nor a constructor) */
function nameOf(member: ts.Node): string | undefined {
    const name = 'name' in member ? (member.name as ts.Node | undefined) : undefined
    return name && ts.isIdentifier(name) ? name.text : undefined
}

interface Boundary {
    readonly notInTheInterface: string[]
    readonly withoutItsConsumer: string[]
    readonly ownPartsOutside: string[]
    readonly protectedOfOneFile: string[]
    readonly untypedOperationNames: string[]
}

async function readBoundary(program: Program, checker: Checker): Promise<Boundary> {
    const contract = (await program.getSourceFile(CONTRACT))!
    const groupOf = new Map<string, string>()
    let operations: ReadonlySet<string> = new Set()
    let sqlBuilderType: Type | undefined
    for (const statement of contract.statements) {
        if (!ts.isInterfaceDeclaration(statement)) {
            continue
        }
        if (statement.name.text in GROUPS) {
            for (const member of statement.members) {
                const name = nameOf(member)
                if (name) {
                    groupOf.set(name, statement.name.text)
                }
            }
        } else if (statement.name.text === 'SqlBuilder') {
            sqlBuilderType = await checker.getTypeAtLocation(statement.name)
        } else if (statement.name.text === 'SqlOperation') {
            const type = await checker.getTypeAtLocation(statement.name)
            operations = new Set((await type.getProperties()).map((symbol) => symbol.name))
        }
    }

    // 1 and 3, over the classes of the SQL builders
    const notInTheInterface: string[] = []
    const protectedMembers: { name: string; file: string; where: string }[] = []
    const declaredIn = new Map<string, Set<string>>()
    const readFrom = new Map<string, Set<string>>()
    for (const file of modulesIn(SQL_BUILDERS)) {
        const source = (await program.getSourceFile(file))!
        const visit = (node: ts.Node): void => {
            if (ts.isPropertyAccessExpression(node) && node.expression.kind === ts.SyntaxKind.ThisKeyword) {
                const files = readFrom.get(node.name.text) ?? new Set<string>()
                files.add(file)
                readFrom.set(node.name.text, files)
            }
            node.forEachChild(visit)
        }
        visit(source)
        for (const declaration of sqlBuilderClassesOf(source)) {
            for (const member of declaration.members) {
                const name = nameOf(member)
                if (!name || ts.isConstructorDeclaration(member) || hasModifier(member, ts.SyntaxKind.StaticKeyword)) {
                    continue
                }
                const where = srcPath(file) + ' ' + declaration.name!.text + '.' + name
                const classes = declaredIn.get(name) ?? new Set<string>()
                classes.add(declaration.name!.text)
                declaredIn.set(name, classes)
                if (hasModifier(member, ts.SyntaxKind.PrivateKeyword)) {
                    continue
                }
                if (hasModifier(member, ts.SyntaxKind.ProtectedKeyword)) {
                    protectedMembers.push({ name, file, where })
                    continue
                }
                if (!(await sqlBuilderType!.getProperty(name))) {
                    notInTheInterface.push(where)
                }
            }
        }
    }
    const protectedOfOneFile: string[] = []
    for (const { name, file, where } of protectedMembers) {
        const overridden = (declaredIn.get(name)?.size ?? 0) > 1
        const readElsewhere = [...(readFrom.get(name) ?? [])].some((reader) => reader !== file)
        if (!overridden && !readElsewhere) {
            protectedOfOneFile.push(where)
        }
    }

    // 2 and 4, over the rest of src/
    const consumersOf = new Map<string, Set<string>>()
    const addConsumer = (name: string, folder: string): void => {
        const users = consumersOf.get(name) ?? new Set<string>()
        users.add(folder)
        consumersOf.set(name, users)
    }
    const ownPartsOutside: string[] = []
    const untypedOperationNames: string[] = []
    for (const file of modulesIn(SRC)) {
        if (file.includes(join('src', 'undistributed'))) {
            continue
        }
        const path = srcPath(file)
        const folder = path.split('/')[0]!
        const source = (await program.getSourceFile(file))!
        const accesses: ts.PropertyAccessExpression[] = []
        const named: ts.StringLiteral[] = []
        const literals: ts.StringLiteral[] = []
        const visit = (node: ts.Node): void => {
            if (ts.isPropertyAccessExpression(node) && groupOf.has(node.name.text) && folder !== 'sqlBuilders') {
                accesses.push(node)
            } else if (ts.isStringLiteral(node)) {
                if (groupOf.has(node.text) && folder !== 'sqlBuilders') {
                    named.push(node)
                }
                if (operations.has(node.text) && node.parent && (ts.isCallExpression(node.parent) || ts.isNewExpression(node.parent))) {
                    literals.push(node)
                }
            }
            node.forEachChild(visit)
        }
        visit(source)
        // A literal names a member only when its type does (keyof SqlOperation, OperationName…): a text of any value
        // that happens to be equal to a name is no reference
        for (const literal of named) {
            if (pickedFromTheInterface(literal)) {
                addConsumer(literal.text, folder)
                continue
            }
            const contextual = await checker.getContextualType(literal)
            if (contextual && (await isUnionOfLiterals(contextual))) {
                addConsumer(literal.text, folder)
            }
        }
        const symbols = accesses.length ? await checker.getSymbolAtLocation(accesses.map((access) => access.name)) : []
        for (let i = 0; i < accesses.length; i++) {
            const declaration = await symbols[i]?.declarations?.[0]?.resolve()
            const owner = declaration?.parent
            if (!declaration || declaration.getSourceFile().fileName !== CONTRACT || !owner || !ts.isInterfaceDeclaration(owner)) {
                continue
            }
            const name = accesses[i]!.name.text
            addConsumer(name, folder)
            if (owner.name.text === 'SqlBuilderForItsParts') {
                ownPartsOutside.push(path + ' ' + name)
            }
        }
        for (const literal of literals) {
            const call = literal.parent as ts.CallExpression | ts.NewExpression

            const index = call.arguments?.indexOf(literal) ?? -1
            const parameter = (await (await checker.getResolvedSignature(call)).getParameters())[index]
            if (!parameter || !/operation/i.test(parameter.name)) {
                continue
            }
            const contextual = await checker.getContextualType(literal)
            if (contextual && (await admitsAnyText(contextual))) {
                const position = source.getLineAndCharacterOfPosition(literal.getStart(source))
                untypedOperationNames.push(path + ':' + (position.line + 1) + " '" + literal.text + "' to " + parameter.name)
            }
        }
    }
    const withoutItsConsumer: string[] = []
    for (const [name, group] of groupOf) {
        const consumers = GROUPS[group]!
        if (consumers.length > 0 && !consumers.some((consumer) => consumersOf.get(name)?.has(consumer))) {
            withoutItsConsumer.push(group + '.' + name)
        }
    }
    return { notInTheInterface, withoutItsConsumer, ownPartsOutside, protectedOfOneFile, untypedOperationNames }
}

describe('SqlBuilderBoundary', () => {
    let api: API
    let boundary: Boundary

    beforeAll(async () => {
        api = await openTsApi()
        const { program, checker } = await openProgram(api, TSCONFIG)
        boundary = await readBoundary(program, checker)
    }, 120_000)

    afterAll(async () => {
        await api.close()
    })

    test('every-public-member-is-in-the-interface', () => {
        expect(boundary.notInTheInterface).toEqual([])
    })

    test('every-member-of-a-group-is-called-by-its-consumer', () => {
        expect(boundary.withoutItsConsumer).toEqual([])
    })

    test('its-own-parts-are-called-only-inside-the-sql-builders', () => {
        expect(boundary.ownPartsOutside).toEqual([])
    })

    test('every-protected-member-is-overridden-or-read-from-another-file', () => {
        expect(boundary.protectedOfOneFile).toEqual([])
    })

    test('a-literal-that-names-an-operation-is-typed', () => {
        expect(boundary.untypedOperationNames).toEqual([])
    })
})
