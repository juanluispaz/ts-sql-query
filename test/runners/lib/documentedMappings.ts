// The native error mappings the documentation promises
// (docs/databases/<database>/errors.md), read as data:
// one entry per database error code or number listed in a row, with the
// reason (and subtype) of that row. The raised-error tests (`raised.*`, see
// raisedErrors.ts) have the engine raise each code and check the library
// reports what its row says.
//
// Left out: entries that depend on more than the code (`... when the message
// ...`, in documentedConditionalMappings), entries a connector produces (they
// name it, `([pg](...))`) and the SQLSTATE classes, which have no single code to
// raise.

import { readFileSync } from 'node:fs'
import type { DatabaseType } from '#ts-sql-query'

export interface DocumentedMapping {
    /** The symbolic code the row names: `ER_DUP_ENTRY`, `unique_violation`, `ORA-00001`, `EREQUEST`. */
    readonly code: string
    /** The number or SQLSTATE: 1062, '23505', 1, 2627. */
    readonly number: number | string
    /** The reason of the row, with its subtype when the row has one: { reason, constraintType: 'unique' }. */
    readonly expected: { reason: string; [subtype: string]: string }
    /** The fields the row says the error carries: `objectName`, `resourceType`. */
    readonly fields: readonly string[]
}

const PAGES: Partial<Record<DatabaseType, string>> = {
    postgreSql: 'postgresql',
    mySql: 'mysql',
    mariaDB: 'mariadb',
    oracle: 'oracle',
    sqlServer: 'sqlserver',
    sqlite: 'sqlite',
}

export function documentedMappings(database: DatabaseType): DocumentedMapping[] {
    const byNumber = new Map<string, DocumentedMapping[]>()
    for (const { mapping, conditional } of documentedEntries(database)) {
        if (conditional) continue
        const key = String(mapping.number)
        byNumber.set(key, [...(byNumber.get(key) ?? []), mapping])
    }
    // A number listed under two different reasons depends on more than the
    // number (the active database, the message): not a single promise to check.
    return [...byNumber.values()].filter((mappings) => new Set(mappings.map((m) => JSON.stringify(m.expected))).size === 1).map((mappings) => mappings[0]!)
}

/** The entries whose reason depends on more than the code: `... when the message reports ...`. */
export function documentedConditionalMappings(database: DatabaseType): DocumentedMapping[] {
    return documentedEntries(database)
        .filter((entry) => entry.conditional)
        .map((entry) => entry.mapping)
}

/** The names of the subtypes the page has: `constraintType`, `objectType`. */
export function documentedSubtypes(database: DatabaseType): Set<string> {
    return new Set([...pageOf(database).matchAll(/<br>\*\*(\w+)\*\*<br>/g)].map((match) => match[1]!))
}

function pageOf(database: DatabaseType): string {
    const page = PAGES[database]
    return page ? readFileSync(new URL('../../../docs/databases/' + page + '/errors.md', import.meta.url), 'utf8') : ''
}

function documentedEntries(database: DatabaseType): Array<{ mapping: DocumentedMapping; conditional: boolean }> {
    const entries: Array<{ mapping: DocumentedMapping; conditional: boolean }> = []
    for (const line of pageOf(database).split('\n')) {
        if (!line.startsWith('| ') || line.startsWith('| Category') || line.startsWith('| ---')) continue
        const cells = line.slice(2, -2).split(' | ')
        if (cells.length !== 4 || cells[2] === '-') continue
        const expected = parseReason(cells[1]!)
        const fields = [...cells[3]!.matchAll(/`(\w+)`/g)].map((match) => match[1]!)
        for (const entry of cells[2]!.split('<br>')) {
            const match = /^`([^`]+)` \/ `([0-9A-Z]+)`: (.*)$/.exec(entry)
            if (!match) continue
            const number = /^\d+$/.test(match[2]!) && database !== 'postgreSql' ? Number(match[2]) : match[2]!
            entries.push({ mapping: { code: match[1]!, number, expected, fields }, conditional: / when | if /.test(match[3]!) })
        }
    }
    return entries
}

function parseReason(cell: string): { reason: string; [subtype: string]: string } {
    const match = /^`(\w+)`(?:<br>\*\*(\w+)\*\*<br>`([^`]+)`)?$/.exec(cell)
    if (!match) throw new Error('Unexpected reason cell in the native mapping docs: ' + cell)
    return match[2] ? { reason: match[1]!, [match[2]]: match[3]! } : { reason: match[1]! }
}
