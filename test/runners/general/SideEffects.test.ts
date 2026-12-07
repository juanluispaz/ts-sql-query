// A module does nothing when it is loaded (CLAUDE.md): `sideEffects` of package.json lists only the one exception,
// src/typeSystem/registerDataTypes.ts, which fills the registry of the data types, and the modules that load it for that
// (an import without names) are the ones a user always starts from. The linter checks what each module does at its top
// level (ts-sql-query/module-without-side-effects); this test, that package.json and the importers agree with it.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, ROOT, SRC, statementsOf } from '../lib/srcModules.js'

const REGISTER = 'typeSystem/registerDataTypes.ts'

// The modules that import it without names, each with its reason
const IMPORTERS: Readonly<Record<string, string>> = {
    'connections/AbstractConnection.ts': 'the base of every connection',
    'tables/Table.ts': 'a table is declared before any connection exists',
    'tables/View.ts': 'a view, like a table',
    'tables/Values.ts': 'a values, like a table',
    'undistributed/testing/infra.ts': 'the helpers of the tests, not distributed',
}

const statements = modulesIn(SRC).flatMap((path) => statementsOf(path))

describe('The modules with effects when they are loaded', () => {
    test('side-effects-of-the-package-is-only-the-registry-of-the-data-types', () => {
        const packageJson = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { sideEffects: unknown }
        expect(packageJson.sideEffects).toEqual(['./' + REGISTER.replace(/\.ts$/, '.js')])
    })

    test('only-the-registry-of-the-data-types-is-imported-without-names', () => {
        const problems = statements.filter((statement) => statement.unassigned && statement.to !== REGISTER)
        expect(problems.map((statement) => statement.from + ' -> ' + statement.to)).toEqual([])
    })

    test('the-modules-a-user-starts-from-load-the-registry', () => {
        const importers = statements.filter((statement) => statement.unassigned && statement.to === REGISTER).map((statement) => statement.from)
        expect(importers.sort()).toEqual(Object.keys(IMPORTERS).sort())
    })
})
