// The modules of src/ import only what they use. `noUnusedLocals` doesn't report an unused name that starts with an
// underscore, so this test reads the syntax of each module and fails on a name it imports and never uses.

import { join, normalize, relative } from 'node:path'
import { execSync } from 'node:child_process'
import * as ts from 'typescript/ast'
import { openTsApi, parseSourceFiles } from '../../lib/tsApi.js'
import { describe, expect, test } from '../../lib/testRunner.js'

const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))

function unusedImportsOf(source: ts.SourceFile): string[] {
    const imported: string[] = []
    const used = new Set<string>()
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node)) {
            const clause = node.importClause
            if (clause?.name) {
                imported.push(clause.name.text)
            }
            const bindings = clause?.namedBindings
            if (bindings && ts.isNamedImports(bindings)) {
                for (const element of bindings.elements) {
                    imported.push(element.name.text)
                }
            }
            if (bindings && ts.isNamespaceImport(bindings)) {
                imported.push(bindings.name.text)
            }
            return
        }
        if (ts.isIdentifier(node)) {
            used.add(node.text)
        }
        node.forEachChild(visit)
    }
    visit(source)
    return imported.filter(name => !used.has(name))
}

describe('The imports of the library', () => {
    test('no-module-imports-a-name-it-does-not-use', async () => {
        const files = execSync("git ls-files 'src/*.ts'", { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(file => file !== '' && !file.endsWith('.d.ts'))
        expect(files.length).toBeGreaterThan(100)
        const api = await openTsApi()
        const sources = await parseSourceFiles(api, files.map(file => join(ROOT, file))).finally(() => api.close())
        const problems: string[] = []
        for (let i = 0; i < files.length; i++) {
            const unused = unusedImportsOf(sources[i]!)
            if (unused.length > 0) {
                problems.push(relative(ROOT, join(ROOT, files[i]!)) + ': ' + unused.join(', '))
            }
        }
        expect(problems).toEqual([])
    })
})
