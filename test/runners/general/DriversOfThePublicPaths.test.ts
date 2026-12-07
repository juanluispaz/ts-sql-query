// A public path that isn't the one of a driver (`ts-sql-query`, `ts-sql-query/postgresql`) loads no driver at run time:
// a program that uses pg must not need mssql installed, nor fail to load on a runtime without `bun:sqlite` (CLAUDE.md,
// "A query runner that imports its driver at run time never goes in index.ts"). The drivers are installed where this
// test runs, so importing the path proves nothing: it follows the imports and re-exports of values from each public
// path, with the parser of FolderLayers.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, ROOT, SRC, type Statement, statementsOf } from '../lib/srcModules.js'

// The packages the library loads at run time that are a driver, or a part of a runtime only some programs run on
const DRIVERS = new Set([
    'bun',
    'bun:sqlite',
    'oracledb',
    'mssql',
    'pg',
    'postgres',
    'mysql2',
    'mariadb',
    'better-sqlite3',
    '@electric-sql/pglite',
    '@sqlite.org/sqlite-wasm',
    'node:sqlite',
    'tarn',
])

// The other packages the library loads at run time, each with its reason
const OTHER_PACKAGES: Readonly<Record<string, string>> = {
    'node:crypto': 'IDEncrypter of the extras of version 1, a path of its own that only who uses it imports',
}

const statements = modulesIn(SRC).flatMap((path) => statementsOf(path, true))
const loads = new Map<string, Statement[]>()
for (let i = 0; i < statements.length; i++) {
    const statement = statements[i]!
    if (statement.ofAValue) {
        loads.set(statement.from, [...(loads.get(statement.from) ?? []), statement])
    }
}

/** The drivers the module loads at run time, directly or through the modules it loads, each with the chain that loads it */
function driversReachedFrom(module: string): string[] {
    const result: string[] = []
    const seen = new Set<string>([module])
    const pending: { module: string; chain: string }[] = [{ module, chain: module }]
    while (pending.length > 0) {
        const current = pending.pop()!
        for (const statement of loads.get(current.module) ?? []) {
            if (statement.isPackage) {
                if (DRIVERS.has(statement.to)) {
                    result.push(current.chain + ' -> ' + statement.to)
                }
            } else if (!seen.has(statement.to)) {
                seen.add(statement.to)
                pending.push({ module: statement.to, chain: current.chain + ' -> ' + statement.to })
            }
        }
    }
    return result
}

const packageJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { exports: Record<string, { default: string } | string> }
const publicModules = Object.keys(packageJson.exports)
    .filter((key) => key !== './package.json' && key !== './__UNSUPPORTED__/*')
    .map((key) => (packageJson.exports[key] as { default: string }).default.replace(/^\.\//, '').replace(/\.js$/, '.ts'))

// A path of version 2 of a driver is in the folder of its database (`exports/v2/postgresql/pg.ts`); one of version 1
// re-exports from one of them
const v2DriverPaths = new Set(publicModules.filter((module) => /^exports\/v2\/[^/]+\/[^/]+\.ts$/.test(module)))
function isDriverPath(module: string): boolean {
    if (v2DriverPaths.has(module)) {
        return true
    }
    return module.startsWith('exports/v1/') && statements.some((statement) => statement.from === module && v2DriverPaths.has(statement.to))
}

describe('The drivers of the public paths', () => {
    test('every-package-the-library-loads-is-classified', () => {
        const packages = [...new Set(statements.filter((statement) => statement.isPackage && statement.ofAValue).map((statement) => statement.to))]
        expect(packages.filter((name) => !DRIVERS.has(name) && OTHER_PACKAGES[name] === undefined)).toEqual([])
    })

    test('a-path-that-is-not-of-a-driver-loads-no-driver', () => {
        const problems = publicModules.filter((module) => !isDriverPath(module)).flatMap(driversReachedFrom)
        expect(problems).toEqual([])
    })

    test('the-paths-and-the-drivers-are-read', () => {
        // The check above would pass on nothing if the parsing broke: the path of mssql loads mssql
        expect(publicModules).toContain('exports/v2/index.ts')
        expect(publicModules.filter((module) => !isDriverPath(module)).length).toBeGreaterThan(20)
        expect(driversReachedFrom('exports/v2/sqlserver/mssql.ts').some((chain) => chain.endsWith(' -> mssql'))).toBe(true)
        expect(isDriverPath('exports/v1/queryRunners/MssqlPoolQueryRunner.ts')).toBe(true)
        expect(isDriverPath('exports/v1/Connection.ts')).toBe(false)
    })
})
