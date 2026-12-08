// A method that overrides one of its base class declares its parameters with the types of the base (CLAUDE.md, "Lint";
// src/sqlBuilders/README.md). TypeScript compares the parameters of methods both ways (bivariance), so an override
// compiles with a narrower parameter (`value2: ZonedInterpretation` where the base says `unknown`), which hides a cast
// nobody sees, or with `any`, which turns the compiler off in its body. This test reads, with the checker, every method
// with a body of a class of src/ (but src/undistributed/, not distributed) that extends another, whose base class has a
// member of the same name: each signature of the method (its overloads, or the method itself) has the parameters of the
// signature of the base in the same position, of the same type. The type parameters of a generic method are compared
// by their position, whatever their names; a parameter that only adds `undefined` to the type of the base (a `?` or a
// default value) is of its type. The fixture below checks that the detection finds a narrower parameter, an `any` and a
// wider one, and leaves the right ones alone.

import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { type API, type Checker, type Program, TypeFlags } from 'typescript/async'
import { openProgram, openProgramOverTexts, openTsApi } from '../../lib/tsApi.js'
import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { ROOT, SRC, modulesIn } from '../lib/srcModules.js'

const TSCONFIG = join(ROOT, 'tsconfig.json')

/** Whether the two types are the same: the same text, or each assignable to the other, any only on both sides */
async function sameType(checker: Checker, mine: Awaited<ReturnType<Checker['getAnyType']>>, base: typeof mine): Promise<boolean> {
    if ((mine.flags & TypeFlags.Any) !== (base.flags & TypeFlags.Any)) {
        return false
    }
    return (await checker.isTypeAssignableTo(mine, base)) && (await checker.isTypeAssignableTo(base, mine))
}

/** The parameters of the overrides whose type isn't the one of the base, as `file Class.method #index name: own <> base` */
async function parametersNotOfTheBase(program: Program, checker: Checker, files: readonly string[]): Promise<string[]> {
    const result: string[] = []
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            result.push(file + ': not in the program')
            continue
        }
        const classes: ts.ClassLikeDeclaration[] = []
        const visit = (node: ts.Node): void => {
            if (
                (ts.isClassDeclaration(node) || ts.isClassExpression(node)) &&
                node.heritageClauses?.some((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
            ) {
                classes.push(node)
            }
            node.forEachChild(visit)
        }
        visit(source)
        for (const declaration of classes) {
            const classType = await checker.getTypeAtLocation(declaration.name ?? declaration)
            const base = (await classType.getBaseTypes())?.[0]
            if (!base) {
                continue
            }
            for (const member of declaration.members) {
                if (!ts.isMethodDeclaration(member) || !member.body || !ts.isIdentifier(member.name)) {
                    continue
                }
                if (member.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.StaticKeyword)) {
                    continue
                }
                const baseSymbol = await base.getProperty(member.name.text)
                const ownSymbol = await classType.getProperty(member.name.text)
                if (!baseSymbol || !ownSymbol) {
                    continue
                }
                const where = file.slice(ROOT.length + 1) + ' ' + (declaration.name?.text ?? '<class>') + '.' + member.name.text
                const baseSignatures = await (await checker.getTypeOfSymbolAtLocation(baseSymbol, member)).getCallSignatures()
                const ownSignatures = await (await checker.getTypeOfSymbolAtLocation(ownSymbol, member)).getCallSignatures()
                if (baseSignatures.length !== ownSignatures.length) {
                    result.push(where + ': ' + ownSignatures.length + ' signatures <> base ' + baseSignatures.length)
                    continue
                }
                for (let j = 0; j < ownSignatures.length; j++) {
                    const own = ownSignatures[j]!
                    const theirs = baseSignatures[j]!
                    const ownTypeParameters = await own.getTypeParameters()
                    const baseTypeParameters = await theirs.getTypeParameters()
                    const renames: [RegExp, string][] = []
                    for (let k = 0; k < ownTypeParameters.length && k < baseTypeParameters.length; k++) {
                        const name = await checker.typeToString(ownTypeParameters[k]!)
                        renames.push([new RegExp('\\b' + name + '\\b', 'g'), await checker.typeToString(baseTypeParameters[k]!)])
                    }
                    for (let i = 0; i < own.parameters.length && i < theirs.parameters.length; i++) {
                        const mine = await checker.getParameterType(own, i)
                        const baseType = await checker.getParameterType(theirs, i)
                        let text = await checker.typeToString(mine)
                        const baseText = await checker.typeToString(baseType)
                        for (const [from, to] of renames) {
                            text = text.replace(from, to)
                        }
                        if (text === baseText || (await sameType(checker, mine, baseType))) {
                            continue
                        }
                        // A ? or a default value adds undefined to the type of the base
                        if (await sameType(checker, mine, await checker.getNullableType(baseType, TypeFlags.Undefined))) {
                            continue
                        }
                        result.push(where + ' #' + i + ': ' + text + ' <> base ' + baseText)
                    }
                }
            }
        }
    }
    return result
}

describe('OverrideParameters', () => {
    let api: API
    let found: string[]

    beforeAll(async () => {
        api = await openTsApi()
        const { program, checker } = await openProgram(api, TSCONFIG)
        const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
        found = await parametersNotOfTheBase(program, checker, files)
    }, 120_000)

    afterAll(async () => {
        await api.close()
    })

    test('an-override-declares-the-parameters-of-its-base', () => {
        expect(found).toEqual([])
    })

    test('the-detection-finds-a-parameter-of-another-type', async () => {
        const file = join(SRC, 'overrideParametersFixture.ts')
        const text = [
            'type Interpretation = "earlier" | "later"',
            'export abstract class Base {',
            '    operation(value: unknown, value2: unknown): void { void value; void value2 }',
            '    other(value: string): void { void value }',
            '    wider(value: string): void { void value }',
            '    generic<T extends string>(value: T): T { return value }',
            '    optional(value: string): void { void value }',
            '    run(value: string): void { void value }',
            '}',
            'export class Narrower extends Base {',
            '    override operation(value: unknown, value2: Interpretation): void { void value; void value2 }',
            '    override other(value: any): void { void value }',
            '    override wider(value: string | number): void { void value }',
            '    override generic<U extends string>(value: U): U { return value }',
            '    override optional(value: string = ""): void { void value }',
            '    override run(): void {}',
            '}',
        ].join('\n')
        const { program, checker, dispose } = await openProgramOverTexts(api, TSCONFIG, [file], new Map([[file, text]]))
        try {
            expect(await parametersNotOfTheBase(program, checker, [file])).toEqual([
                'src/overrideParametersFixture.ts Narrower.operation #1: Interpretation <> base unknown',
                'src/overrideParametersFixture.ts Narrower.other #0: any <> base string',
                'src/overrideParametersFixture.ts Narrower.wider #0: string | number <> base string',
            ])
        } finally {
            await dispose()
        }
    }, 120_000)
})
