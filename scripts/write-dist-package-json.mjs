// Writes the package.json that is published: the one of the repository without its `imports`,
// whose aliases point at src/ and test/, which aren't published.
// Usage: node scripts/write-dist-package-json.mjs [<destination directory>]   (default: dist)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const destination = process.argv[2] ?? 'dist'
const text = readFileSync('package.json', 'utf8')
const pkg = JSON.parse(text)
delete pkg.imports
const indentation = /^\{\r?\n([ \t]+)"/.exec(text)?.[1] ?? '    '
writeFileSync(join(destination, 'package.json'), JSON.stringify(pkg, null, indentation) + (text.endsWith('\n') ? '\n' : ''))
