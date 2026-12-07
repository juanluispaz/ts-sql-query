// What the hover of a call shows: the signature the call resolves to and its JSDoc.
// Usage: bun test/lib/signatureDoc.ts <file>:<line>:<column> [--ts-server tsgo]
// (line and column 1-based, on the name of the called member; the file is compiled with the options of
// test/tsconfig.json, or of tsconfig.json for a file of src/). See CLAUDE.md, "Comments in src/".

import { resolve } from 'node:path'
import * as ts from 'typescript/ast'
import { openTsApi, tsServerFromArgs } from './tsApi.js'

const [spec] = process.argv.slice(2).filter((a) => !a.startsWith('--') && a !== 'tsgo' && a !== 'tsrs')
const m = spec?.match(/^(.*):(\d+):(\d+)$/)
if (!m) {
    console.error('usage: bun test/lib/signatureDoc.ts <file>:<line>:<column> [--ts-server tsgo]')
    process.exit(2)
}
const file = resolve(m[1]!)
const api = await openTsApi(tsServerFromArgs(process.argv.slice(2)))
try {
    const parsed = await api.parseConfigFile(resolve(m[1]!.startsWith('src/') ? 'tsconfig.json' : 'test/tsconfig.json'))
    const program = await api.createProgram([file], { ...parsed.options, noEmit: true })
    const checker = program.getProject().checker
    const sf = await program.getSourceFile(file)
    if (!sf) throw new Error(`${m[1]} is not in the program`)
    const pos = sf.getPositionOfLineAndCharacter(Number(m[2]) - 1, Number(m[3]) - 1)
    let call: ts.Node | undefined
    const visit = (n: ts.Node): void => {
        if (n.pos > pos || n.end < pos) return
        if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && n.expression.getStart(sf) <= pos && pos <= n.expression.end) call = n
        n.forEachChild(visit)
    }
    visit(sf)
    if (!call) throw new Error(`no call at ${spec}`)
    const signature = await checker.getResolvedSignature(call)
    console.log(await checker.signatureToString(signature))
    const declaration = await signature.declaration?.resolve()
    const docs = declaration?.jsDoc?.map((d) => d.getText()) ?? []
    console.log(docs.length ? docs.join('\n') : '(no JSDoc on that signature)')
} finally {
    await api.close()
}
