// A class that extends a class of another module can be evaluated only once that module is: if the module of the parent
// imports, directly or through others, the module of the child, loading the parent first evaluates the child first, and
// `extends` throws a ReferenceError. That depends on which module the program imports first: an entry point of the
// package can be fine and a deep import (`ts-sql-query/__UNSUPPORTED__/...`) not. This test reads the imports that
// exist at run time (not `import type` nor `type` specifiers) of every module of src/ and checks that no class extends
// a class of a module that reaches its own module.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, SRC, srcPath, statementsOf } from '../lib/srcModules.js'

interface ModuleImports {
    // the modules of src/ it loads at run time (an import or a re-export of a value), relative to src/
    readonly modules: Set<string>
    // the module each name imported at run time comes from
    readonly origins: Map<string, string>
    // the parents of the classes it declares, by their name in this module
    readonly parents: string[]
}

const EXTENDS = /^\s*(?:export\s+)?(?:abstract\s+)?class\s+\w+(?:<[^{]*?>)?\s+extends\s+(\w+)/gm

function importsOf(path: string): ModuleImports {
    const modules = new Set<string>()
    const origins = new Map<string, string>()
    const statements = statementsOf(path)
    for (let i = 0; i < statements.length; i++) {
        const statement = statements[i]!
        if (!statement.ofAValue) {
            continue
        }
        modules.add(statement.to)
        for (const name of statement.valueNames) {
            origins.set(name, statement.to)
        }
    }
    const parents = [...readFileSync(path, 'utf8').matchAll(EXTENDS)].map((match) => match[1]!)
    return { modules, origins, parents }
}

const imports = new Map<string, ModuleImports>()
for (const path of modulesIn(SRC)) {
    imports.set(srcPath(path), importsOf(path))
}

function reaches(from: string, to: string): boolean {
    const seen = new Set<string>()
    const pending = [from]
    while (pending.length > 0) {
        const current = pending.pop()!
        if (current === to) {
            return true
        }
        if (seen.has(current)) {
            continue
        }
        seen.add(current)
        for (const next of imports.get(current)?.modules ?? []) {
            pending.push(next)
        }
    }
    return false
}

describe('The order the modules load in', () => {
    test('no-class-extends-a-class-of-a-module-that-imports-its-own', () => {
        const problems: string[] = []
        for (const [path, { origins, parents }] of imports) {
            for (const parent of parents) {
                const origin = origins.get(parent)
                if (origin && imports.has(origin) && reaches(origin, path)) {
                    problems.push(path + ' extends ' + parent + ' of ' + origin + ', which imports it back')
                }
            }
        }
        expect(problems).toEqual([])
    })

    test('the-modules-of-the-type-system-are-read', () => {
        // The classes of the data types are found: the check above would pass on nothing if the parsing broke
        const equalable = imports.get(srcPath(join(SRC, 'typeSystem', 'equalable.ts')))
        expect(equalable?.parents).toContain('NullableType')
        expect(equalable?.origins.get('NullableType')).toBe(srcPath(join(SRC, 'typeSystem', 'nullable.ts')))
    })
})
