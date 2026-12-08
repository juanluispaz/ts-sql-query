// The lint rule wildcard-alias (test/lib/lint/plugin.ts) asks for the alias of a wildcard (`LogicalOperand` for
// `LogicalValueSourceLike<any, any>`) where the wildcard is written as it is, from the list of the aliases in
// .oxlintrc.json: the rule reads one file at a time and can't find the aliases of the other modules. This test reads
// every module of src/ (but src/undistributed/, not distributed) and checks that the list is the one of src/: every
// alias without type parameters whose type is a reference with only `any` as its type arguments (`type AnyType =
// BaseType<any>`), with the module that declares it and whether it exports it, and nothing else. The rule finds the
// type by its name in the module (also imported under another name or read from a namespace); with the checker, this
// test finds it by its symbol, however it arrives (a re-export, an alias of the module): no reference with only `any`
// as its arguments to the type of an alias is written outside the alias (one that isn't exported, outside its module).

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { type Checker, type Program, type Symbol, SymbolFlags } from 'typescript/async'
import { openProgram, openProgramOverTexts, openTsApi, parseSourceFiles, parseSourceText } from '../../lib/tsApi.js'
import { beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, ROOT, SRC } from '../lib/srcModules.js'

interface WildcardAlias {
    readonly type: string
    readonly alias: string
    readonly file: string
    readonly exported: boolean
}

/** The aliases of a wildcard a module declares */
function aliasesOf(source: ts.SourceFile, file: string): WildcardAlias[] {
    const result: WildcardAlias[] = []
    for (const statement of source.statements) {
        if (!ts.isTypeAliasDeclaration(statement) || statement.typeParameters || !ts.isTypeReferenceNode(statement.type)) {
            continue
        }
        const args = statement.type.typeArguments
        if (!args || args.length === 0 || !args.every((arg) => arg.kind === ts.SyntaxKind.AnyKeyword)) {
            continue
        }
        result.push({
            type: statement.type.getText(source).replace(/\s+/g, ' '),
            alias: statement.name.text,
            file,
            exported: !!statement.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword),
        })
    }
    return result
}

/** The aliases of the rule in .oxlintrc.json (its comments are whole lines) */
function configuredAliases(): WildcardAlias[] {
    const text = readFileSync(join(ROOT, '.oxlintrc.json'), 'utf8')
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n')
    const config = JSON.parse(text) as { overrides: { rules?: Record<string, unknown> }[] }
    for (const override of config.overrides) {
        const rule = override.rules?.['ts-sql-query/wildcard-alias']
        if (Array.isArray(rule)) {
            return (rule[1] as { aliases: WildcardAlias[] }).aliases
        }
    }
    return []
}

/** The references with only any as their arguments: `X<any, any>` */
function wildcardsOf(source: ts.SourceFile): ts.TypeReferenceNode[] {
    const result: ts.TypeReferenceNode[] = []
    const visit = (node: ts.Node): void => {
        if (
            ts.isTypeReferenceNode(node) &&
            node.typeArguments &&
            node.typeArguments.length > 0 &&
            node.typeArguments.every((argument) => argument.kind === ts.SyntaxKind.AnyKeyword)
        ) {
            result.push(node)
        }
        node.forEachChild(visit)
    }
    visit(source)
    return result
}

/** The type a name refers to, through the imports and re-exports, as `<file in lower case>#<name>` */
async function targetOf(checker: Checker, name: ts.EntityName): Promise<string | undefined> {
    let symbol: Symbol | undefined = await checker.getSymbolAtLocation(name)
    if (symbol && (symbol.flags & SymbolFlags.Alias) !== 0) {
        symbol = await checker.getAliasedSymbol(symbol)
    }
    const declaration = symbol?.declarations[0]
    return symbol && declaration ? declaration.path.toLowerCase() + '#' + symbol.name : undefined
}

/** The wildcards written as they are where an alias says them, as `file: text :: alias` */
async function wildcardsWithoutTheirAlias(program: Program, checker: Checker, aliases: readonly WildcardAlias[], files: readonly string[]): Promise<string[]> {
    // The type of each alias, by its symbol, with the number of its arguments
    const targets = new Map<string, WildcardAlias>()
    for (const alias of aliases) {
        const source = await program.getSourceFile(join(ROOT, alias.file))
        const declaration = source?.statements.find((statement) => ts.isTypeAliasDeclaration(statement) && statement.name.text === alias.alias)
        if (!declaration || !ts.isTypeAliasDeclaration(declaration) || !ts.isTypeReferenceNode(declaration.type)) {
            throw new Error('The alias ' + alias.alias + ' is not in ' + alias.file)
        }
        const target = await targetOf(checker, declaration.type.typeName)
        if (target === undefined) {
            throw new Error('The type of the alias ' + alias.alias + ' can not be resolved')
        }
        targets.set(target + '/' + String(declaration.type.typeArguments?.length ?? 0), alias)
    }
    const result: string[] = []
    for (const file of files) {
        const source = await program.getSourceFile(file)
        if (!source) {
            result.push(file + ': not in the program')
            continue
        }
        const relative = file.slice(ROOT.length + 1)
        for (const reference of wildcardsOf(source)) {
            const target = await targetOf(checker, reference.typeName)
            const alias = target === undefined ? undefined : targets.get(target + '/' + String(reference.typeArguments!.length))
            if (!alias || (!alias.exported && alias.file !== relative)) {
                continue
            }
            const parent = reference.parent
            if (ts.isTypeAliasDeclaration(parent) && parent.name.text === alias.alias && alias.file === relative) {
                continue
            }
            result.push(relative + ': ' + reference.getText(source).replace(/\s+/g, ' ') + ' :: ' + alias.alias)
        }
    }
    return result
}

function sorted(aliases: readonly WildcardAlias[]): WildcardAlias[] {
    return [...aliases].sort((a, b) => a.type.localeCompare(b.type))
}

describe('WildcardAliases', () => {
    const found: WildcardAlias[] = []

    beforeAll(async () => {
        const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
        const api = await openTsApi()
        try {
            const sources = await parseSourceFiles(api, files)
            for (let i = 0; i < files.length; i++) {
                found.push(...aliasesOf(sources[i]!, files[i]!.slice(ROOT.length + 1)))
            }
        } finally {
            await api.close()
        }
    }, 60_000)

    test('the-list-of-the-rule-is-the-one-of-src', () => {
        expect(sorted(configuredAliases())).toEqual(sorted(found))
    })

    test('every-wildcard-with-an-alias-is-written-with-it', async () => {
        const api = await openTsApi()
        try {
            const { program, checker } = await openProgram(api, join(ROOT, 'tsconfig.json'))
            const files = modulesIn(SRC).filter((file) => !file.includes(join('src', 'undistributed')))
            expect(await wildcardsWithoutTheirAlias(program, checker, configuredAliases(), files)).toEqual([])
        } finally {
            await api.close()
        }
    }, 120_000)

    test('the-detection-finds-a-wildcard-however-its-type-arrives', async () => {
        const api = await openTsApi()
        try {
            const types = join(SRC, 'wildcardAliasesFixtureTypes.ts')
            const reexport = join(SRC, 'wildcardAliasesFixtureReexport.ts')
            const file = join(SRC, 'wildcardAliasesFixture.ts')
            const texts = new Map([
                [types, 'export interface Thing<A, B> { a: A; b: B }\nexport type AnyThing = Thing<any, any>'],
                [reexport, "export type { Thing as Renamed } from './wildcardAliasesFixtureTypes.js'"],
                [
                    file,
                    [
                        "import type { Thing as T } from './wildcardAliasesFixtureTypes.js'",
                        "import type * as types from './wildcardAliasesFixtureTypes.js'",
                        "import type { Renamed } from './wildcardAliasesFixtureReexport.js'",
                        'export let a: T<any, /* a comment */ any>',
                        'export let b: types.Thing<any, any>',
                        'export let c: Renamed<any, any>',
                        'export let d: T<any, string>',
                        'export let e: types.AnyThing',
                    ].join('\n'),
                ],
            ])
            const { program, checker, dispose } = await openProgramOverTexts(api, join(ROOT, 'tsconfig.json'), [types, reexport, file], texts)
            try {
                const aliases: WildcardAlias[] = [{ type: 'Thing<any, any>', alias: 'AnyThing', file: 'src/wildcardAliasesFixtureTypes.ts', exported: true }]
                expect(await wildcardsWithoutTheirAlias(program, checker, aliases, [types, file])).toEqual([
                    'src/wildcardAliasesFixture.ts: T<any, /* a comment */ any> :: AnyThing',
                    'src/wildcardAliasesFixture.ts: types.Thing<any, any> :: AnyThing',
                    'src/wildcardAliasesFixture.ts: Renamed<any, any> :: AnyThing',
                ])
            } finally {
                await dispose()
            }
        } finally {
            await api.close()
        }
    }, 120_000)

    test('the-detection-finds-an-alias-of-a-wildcard', async () => {
        const api = await openTsApi()
        try {
            const source = await parseSourceText(
                api,
                join(SRC, 'wildcardAliasesFixture.ts'),
                [
                    'export type AnyThing = Thing<any, any>',
                    'type AnyLocal = Local<any>',
                    'type Mixed = Thing<any, string>',
                    'type Generic<T> = Thing<any, T>',
                    'type Nested = Thing<Other<any>>',
                ].join('\n'),
            )
            expect(aliasesOf(source, 'src/wildcardAliasesFixture.ts')).toEqual([
                { type: 'Thing<any, any>', alias: 'AnyThing', file: 'src/wildcardAliasesFixture.ts', exported: true },
                { type: 'Local<any>', alias: 'AnyLocal', file: 'src/wildcardAliasesFixture.ts', exported: false },
            ])
        } finally {
            await api.close()
        }
    }, 60_000)
})
