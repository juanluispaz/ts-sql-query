// Imports every entry of the `exports` of the package by its name (`ts-sql-query/postgresql/pg`), as a user's code
// would: dist/ (run `build` first), with the package.json that is published, is packed with `npm pack` (so only what
// its `files` publishes goes) and unpacked into the node_modules of a temporary consumer, next to the drivers of the
// repository, and a module of that consumer imports each path, so the map of exports resolves it. It reports which
// fail to load. A path of a Bun driver (`bun-sql`, `bun-sqlite`) imports `bun`, so it is tried only under Bun; a path
// with `*` (`./__UNSUPPORTED__/*`) names no module, so it is counted apart and not tried. Exit 1 when one fails.
// Usage: node scripts/dist-smoke.mjs   |   bun scripts/dist-smoke.mjs
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const dist = join(root, 'dist')
if (!existsSync(join(dist, 'exports'))) {
    console.log('dist smoke: dist/ has no build; run `build` first')
    process.exit(1)
}
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const underBun = typeof process.versions.bun === 'string'

const consumer = mkdtempSync(join(tmpdir(), 'ts-sql-query-dist-smoke-'))
let ok = 0
let skipped = 0
let wildcards = 0
const failed = []
try {
    const modules = join(consumer, 'node_modules')
    mkdirSync(modules)
    for (const name of readdirSync(join(root, 'node_modules'))) {
        if (name !== pkg.name) symlinkSync(join(root, 'node_modules', name), join(modules, name))
    }
    const staged = join(consumer, 'staged')
    cpSync(dist, staged, { recursive: true })
    execFileSync(process.execPath, [join(root, 'scripts/write-dist-package-json.mjs'), staged], { cwd: root, stdio: 'inherit' })
    const tarball = execFileSync('npm', ['pack', '--ignore-scripts', '--silent', '--pack-destination', consumer], { cwd: staged, encoding: 'utf8' })
        .trim()
        .split('\n')
        .pop()
    const installed = join(modules, pkg.name)
    mkdirSync(installed)
    execFileSync('tar', ['-xzf', join(consumer, tarball), '-C', installed, '--strip-components', '1'])
    writeFileSync(join(consumer, 'package.json'), '{ "type": "module" }\n')
    // A dynamic import resolves from the module that calls it: this one, inside the consumer
    writeFileSync(join(consumer, 'load.mjs'), 'export function load(specifier) {\n    return import(specifier)\n}\n')
    const { load } = await import(pathToFileURL(join(consumer, 'load.mjs')).href)

    for (const [path, target] of Object.entries(pkg.exports)) {
        if (path.includes('*')) {
            wildcards++
            continue
        }
        if (path === './package.json') continue
        const file = typeof target === 'string' ? target : target.default
        if (typeof file !== 'string' || !file.endsWith('.js')) continue
        if (!underBun && /\/bun-sql(ite)?\.js$/.test(file)) {
            skipped++
            continue
        }
        const specifier = pkg.name + path.slice(1)
        try {
            await load(specifier)
            ok++
        } catch (error) {
            failed.push(`${specifier}: ${String(error instanceof Error ? error.message : error).split('\n')[0]}`)
        }
    }
} finally {
    rmSync(consumer, { recursive: true, force: true })
}
console.log(
    `dist smoke (${underBun ? 'bun' : 'node'}): ${ok} loaded by the name of the package, ${failed.length} failed, ${skipped} of Bun skipped, ${wildcards} with * not tried`,
)
for (const f of failed) console.log(`  ${f}`)
if (failed.length) process.exit(1)
