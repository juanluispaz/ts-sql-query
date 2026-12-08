// The modules of src/ and their import and export statements, read from the text of each module: the parser that the
// tests of the structure of src/ share (FolderLayers, DriversOfThePublicPaths, SideEffects, ModuleLoadOrder).

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, normalize, relative, sep } from 'node:path'

export const ROOT = normalize(join(import.meta.dirname, '..', '..', '..'))
export const SRC = join(ROOT, 'src')

/** The paths of the `.ts` modules of the folder and its subfolders (not the `.d.ts`) */
export function modulesIn(folder: string): string[] {
    const result: string[] = []
    for (const name of readdirSync(folder)) {
        const path = join(folder, name)
        if (statSync(path).isDirectory()) {
            result.push(...modulesIn(path))
        } else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) {
            result.push(path)
        }
    }
    return result
}

/** The path of a module relative to src/, with `/` */
export function srcPath(path: string): string {
    return relative(SRC, path).split(sep).join('/')
}

export interface Statement {
    /** The module, relative to src/ */
    readonly from: string
    /** The module it imports, relative to src/ with its `.ts`, or the name of the package (`pg`, `node:crypto`) */
    readonly to: string
    /** `to` is a package, not a module of src/ */
    readonly isPackage: boolean
    readonly reExport: boolean
    /** It loads `to` at run time: not an `import type`, nor a list of `type` names only */
    readonly ofAValue: boolean
    /** An import without names (`import './x.js'`): it loads the module only for what it does when it is loaded */
    readonly unassigned: boolean
    /** The names an import gives the values it takes from `to` in the module (`b` of `a as b`, not a `type` name) */
    readonly valueNames: readonly string[]
}

const STATEMENT = /^(import|export)\s+(type\s+)?(?:(\*\s+as\s+\w+|\*|\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*(?:from\s+)?['"]([^'"]+)['"]/gm
const LOCAL_EXPORT = /^export\s+(type\s+)?\{([^}]*)\}\s*;?\s*$/gm
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)|\brequire\(\s*['"]([^'"]+)['"]\s*\)/g

/** The name a module gives to what it imports: `b` in `a as b`, without a `type` */
function localNameOf(name: string): string {
    const parts = name.replace(/^type\s+/, '').split(/\s+as\s+/)
    return parts[parts.length - 1]!.trim()
}

/** The import and export statements of the module; with `packages`, also those of packages and the dynamic imports */
export function statementsOf(path: string, packages = false): Statement[] {
    const text = readFileSync(path, 'utf8')
    const result: Statement[] = []
    const imported = new Map<string, Statement>()
    for (const match of text.matchAll(STATEMENT)) {
        const specifier = match[5]!
        const isPackage = !specifier.startsWith('.')
        if (isPackage && !packages) {
            continue
        }
        const names = (match[4] ?? '')
            .split(',')
            .map((name) => name.trim())
            .filter((name) => name !== '')
        const ofAValue = !match[2] && (match[3] !== undefined || names.length === 0 || names.some((name) => !name.startsWith('type ')))
        const to = isPackage ? specifier : srcPath(normalize(join(dirname(path), specifier.replace(/\.js$/, '.ts'))))
        const unassigned = match[1] === 'import' && !match[2] && match[3] === undefined && match[4] === undefined
        const valueNames: string[] = []
        if (match[1] === 'import' && !match[2]) {
            if (match[3] !== undefined && !match[3].startsWith('*')) {
                valueNames.push(match[3])
            }
            for (const name of names) {
                if (!name.startsWith('type ')) {
                    valueNames.push(localNameOf(name))
                }
            }
        }
        const statement: Statement = { from: srcPath(path), to, isPackage, reExport: match[1] === 'export', ofAValue, unassigned, valueNames }
        result.push(statement)
        if (match[1] === 'import') {
            if (match[3] !== undefined && !match[3].startsWith('*')) {
                imported.set(match[3], statement)
            }
            for (const name of names) {
                imported.set(localNameOf(name), statement)
            }
        }
    }
    // `export { name }` of a name the module imports re-exports it as an `export … from` does
    for (const match of text.matchAll(LOCAL_EXPORT)) {
        const names = match[2]!.split(',').map(
            (name) =>
                name
                    .trim()
                    .replace(/^type\s+/, '')
                    .split(/\s+as\s+/)[0]!,
        )
        for (const name of names) {
            const source = imported.get(name)
            if (source) {
                result.push({ ...source, reExport: true, ofAValue: source.ofAValue && !match[1], unassigned: false, valueNames: [] })
            }
        }
    }
    if (packages) {
        for (const match of text.matchAll(DYNAMIC_IMPORT)) {
            const specifier = (match[1] ?? match[2])!
            const isPackage = !specifier.startsWith('.')
            const to = isPackage ? specifier : srcPath(normalize(join(dirname(path), specifier.replace(/\.js$/, '.ts'))))
            result.push({ from: srcPath(path), to, isPackage, reExport: false, ofAValue: true, unassigned: false, valueNames: [] })
        }
    }
    return result
}
