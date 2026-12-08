// The lint rule wildcard-alias (test/lib/lint/plugin.ts) asks for the alias of a wildcard (`LogicalOperand` for
// `LogicalValueSourceLike<any, any>`) where the wildcard is written as it is, from the list of the aliases in
// .oxlintrc.json: the rule reads one file at a time and can't find the aliases of the other modules. This test reads
// every module of src/ (but src/undistributed/, not distributed) and checks that the list is the one of src/: every
// alias without type parameters whose type is a reference with only `any` as its type arguments (`type AnyType =
// BaseType<any>`), with the module that declares it and whether it exports it, and nothing else.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ts from 'typescript/ast'
import { openTsApi, parseSourceFiles, parseSourceText } from '../../lib/tsApi.js'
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
