// Every name the library adds to a query starts and ends with an underscore and is made in tables/generatedNames.ts
// (src/sqlBuilders/README.md, "The names the library writes"). This test finds, in the texts of the rest of src/, a name
// of that form written by hand, or one of the forms it had before (`o_` + a number, `tsq_z`).

import { readFileSync } from 'node:fs'
import { describe, expect, test } from '../../lib/testRunner.js'
import { modulesIn, SRC, srcPath } from '../lib/srcModules.js'

const NAMES_BY_HAND: readonly RegExp[] = [
    // A name in a text: `_old_`, `_sorted_1_`
    /(?<![A-Za-z0-9_])_[a-z]+(?:_\d+)?_(?![A-Za-z0-9_])/,
    // The beginning of one, followed by its number: `'_sorted_' +`, `'o_' +`
    /(?<![A-Za-z0-9])_?[a-z]+_['"`] \+/,
    // `tsq_` is for the functions of the library, written with their parenthesis
    /(?<![A-Za-z0-9_])tsq_[a-z]\b/,
]

/** The texts of a line of code: what is between its quotes */
function textsOf(line: string): string[] {
    return line.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g) ?? []
}

describe('The names the library writes in a query', () => {
    test('every-name-is-made-in-generated-names', () => {
        const found: string[] = []
        for (const path of modulesIn(SRC)) {
            const module = srcPath(path)
            if (module === 'tables/generatedNames.ts' || module.startsWith('exports/') || module.startsWith('undistributed/')) {
                continue
            }
            for (const line of readFileSync(path, 'utf8').split('\n')) {
                const code = line.trim().replace(/ \/\/ .*$/, '')
                if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) {
                    continue
                }
                // A text followed by `+` is the beginning of a name when it ends in an underscore
                const texts = textsOf(code).map((text) => (code.includes(text + ' +') ? text + ' +' : text))
                if (texts.some((text) => NAMES_BY_HAND.some((name) => name.test(text)))) {
                    found.push(module + ': ' + code)
                }
            }
        }
        expect(found).toEqual([])
    })
})
