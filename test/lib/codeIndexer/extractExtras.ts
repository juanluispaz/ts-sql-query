// The extra dimensions of the index, kept out of extractSrc.ts to keep that file focused:
//
//   - version_gate : compatibility-version comparisons in the SqlBuilders (case E).
//   - sql_emit     : SQL string literals emitted by the SqlBuilders (the build-side
//                    bridge for `--emits-keyword`, case D/F).
//   - producer     : public members whose RETURN TYPE resolves to an indexed symbol —
//                    "what call returns a receiver of this type" (case B).
//   - bug_marker   : `// TODO[BUG]` markers across the test matrix (case C/D/F).
//
// All read the UNIFIED program (owned by build.ts); nothing is parsed in isolation.
// version_gate / sql_emit / producer reuse the declMap built by extractSrc (so a
// producer's return type resolves to our symbol rows). bug_marker is a plain comment scan.

import * as ts from 'typescript/ast'
import { readFileSync } from 'node:fs'
import { cellOf } from './extractTests.js'
import { memberName } from './extractSrc.js'
import { sourceFilesOf, type DeclMap, type IndexProgram, type Resolver, type RowRef } from './resolve.js'
import type { EmittedSqlRow, Ids, ModuleRow, ProducerRow, ReferenceRow, SqlEmitRow, TodoMarkerRow, VersionGateRow } from './model.js'

export interface ExtrasExtract {
    versionGates: VersionGateRow[]
    sqlEmits: SqlEmitRow[]
    producers: ProducerRow[]
    references: ReferenceRow[]
}

// Classify a TypeReferenceNode by the POSITION it occupies, for the reference dimension:
//   'type-arg' — inside a generic's typeArguments (`Outer<This>`); nested args (`A<B<C>>`) each
//                see their direct parent, so B and C are type-arg while the outermost A is not.
//   'param'    — a parameter's declared type.
//   'field'    — a property/field's declared type.
// Null for positions covered elsewhere (a method/fn RETURN type → the producer dimension) or not
// captured (local var annotations, etc.).
function typeRefRole(node: ts.TypeReferenceNode): 'type-arg' | 'param' | 'field' | null {
    const p = node.parent
    if (!p) return null
    if ((ts.isTypeReferenceNode(p) || ts.isExpressionWithTypeArguments(p)) && !!p.typeArguments && p.typeArguments.indexOf(node) >= 0) return 'type-arg'
    if (ts.isParameterDeclaration(p) && p.type === node) return 'param'
    if ((ts.isPropertyDeclaration(p) || ts.isPropertySignatureDeclaration(p)) && p.type === node) return 'field'
    return null
}

// The nearest enclosing INDEXED declaration of a reference — climbs parents to the first node the
// declMap knows (a method/property → member row; a top-level fn/type → symbol row). Lets the
// reference carry its enclosure as a traceable FK instead of a vague name; span/owner/name come
// from the joined row, never duplicated.
function enclosingDecl(node: ts.Node, declMap: DeclMap): RowRef | null {
    let p = node.parent
    while (p) {
        const r = declMap.get(p)
        if (r) return r
        p = p.parent
    }
    return null
}

const OP_TEXT: Partial<Record<ts.SyntaxKind, string>> = {
    [ts.SyntaxKind.LessThanToken]: '<',
    [ts.SyntaxKind.LessThanEqualsToken]: '<=',
    [ts.SyntaxKind.GreaterThanToken]: '>',
    [ts.SyntaxKind.GreaterThanEqualsToken]: '>=',
    [ts.SyntaxKind.EqualsEqualsEqualsToken]: '===',
    [ts.SyntaxKind.ExclamationEqualsEqualsToken]: '!==',
    [ts.SyntaxKind.EqualsEqualsToken]: '==',
    [ts.SyntaxKind.ExclamationEqualsToken]: '!=',
}

// Per-db compatibility-version fields the SqlBuilders branch on. A property access whose
// trailing name is one of these, compared against a numeric literal, is a version gate.
const VERSION_FIELDS = new Set(['compatibilityVersion'])

interface Scope {
    name: string | null
    startLine: number | null
    endLine: number | null
}

// Track the nearest NAMED enclosing function/method/accessor while walking, and run
// `onNode` for every node with that scope — the shared spine for version_gate + sql_emit.
function walkWithScope(sf: ts.SourceFile, onNode: (node: ts.Node, scope: Scope) => void): void {
    const stack: Scope[] = []
    const nearest = (): Scope => {
        for (let i = stack.length - 1; i >= 0; i--) if (stack[i]!.name) return stack[i]!
        return { name: null, startLine: null, endLine: null }
    }
    const scopeFor = (node: ts.Node): Scope | null => {
        const at = (name: string | null): Scope => {
            const s = sf.getLineAndCharacterOfPosition(node.getStart(sf))
            const e = sf.getLineAndCharacterOfPosition(node.getEnd())
            return { name, startLine: s.line + 1, endLine: e.line + 1 }
        }
        if (ts.isFunctionDeclaration(node)) return at(node.name?.text ?? null)
        if (ts.isMethodDeclaration(node)) return at(memberName(node))
        if (ts.isGetAccessorDeclaration(node)) return at(ts.isIdentifier(node.name) ? node.name.text : null)
        if (ts.isSetAccessorDeclaration(node)) return at(ts.isIdentifier(node.name) ? node.name.text : null)
        if (ts.isConstructorDeclaration(node)) return at('constructor')
        if (ts.isFunctionExpression(node)) return at(node.name?.text ?? null)
        return null
    }
    const visit = (node: ts.Node): void => {
        onNode(node, nearest())
        const sc = scopeFor(node)
        if (sc) stack.push(sc)
        node.forEachChild(visit)
        if (sc) stack.pop()
    }
    visit(sf)
}

// A SQL-ish string literal worth indexing: has at least one letter and either a space or
// a `(` (so it reads like a clause/fragment, not a one-char separator or identifier).
function looksLikeSql(text: string): boolean {
    if (!/[a-zA-Z]/.test(text)) return false
    return text.includes(' ') || text.includes('(') || text.length >= 4
}

// The tokens a file's reference roles resolve, in one batch before the walk that records them.
function referenceTokensOf(sf: ts.SourceFile): ts.Node[] {
    const tokens: ts.Node[] = []
    const visit = (node: ts.Node): void => {
        if (ts.isTypeReferenceNode(node) && typeRefRole(node)) {
            const tn = node.typeName
            tokens.push(ts.isQualifiedName(tn) ? tn.right : tn)
        }
        if (ts.isNewExpression(node)) {
            const expr = node.expression
            const tok = ts.isIdentifier(expr) ? expr : ts.isPropertyAccessExpression(expr) ? expr.name : null
            if (tok) tokens.push(tok)
        }
        if (ts.isPropertyAccessExpression(node) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) tokens.push(node.name)
        if (ts.isComputedPropertyName(node) && ts.isIdentifier(node.expression)) tokens.push(node.expression)
        node.forEachChild(visit)
    }
    visit(sf)
    return tokens
}

// version_gate + sql_emit + producer, over src/ (moduleIdByPath gives each file its module row).
export async function extractExtras(ip: IndexProgram, resolver: Resolver, declMap: DeclMap, modules: ModuleRow[], ids: Ids): Promise<ExtrasExtract> {
    const versionGates: VersionGateRow[] = []
    const sqlEmits: SqlEmitRow[] = []
    const producers: ProducerRow[] = []
    const references: ReferenceRow[] = []
    const moduleByPath = new Map<string, ModuleRow>(modules.map((m) => [m.path, m]))

    const files = ip.relFiles.filter((rel) => {
        const mod = moduleByPath.get(rel)
        return mod !== undefined && mod.area !== 'simplified'
    })
    for (const { rel, sf } of await sourceFilesOf(ip, files)) {
        const mod = moduleByPath.get(rel)!
        const isSqlBuilder = mod.area === 'sqlBuilders'
        const tokens = referenceTokensOf(sf)
        const resolvedList = await resolver.resolveMany(tokens)
        const resolved = new Map<ts.Node, RowRef | null>()
        for (let i = 0; i < tokens.length; i++) resolved.set(tokens[i]!, resolvedList[i] ?? null)
        const resolveToken = (tok: ts.Node): RowRef | null => resolved.get(tok) ?? null

        walkWithScope(sf, (node, scope) => {
            // version_gate: <prop>.compatibilityVersion <op> <number>
            if (ts.isBinaryExpression(node) && OP_TEXT[node.operatorToken.kind]) {
                const sides: [ts.Expression, ts.Expression] = [node.left, node.right]
                for (let s = 0; s < 2; s++) {
                    const fieldExpr = sides[s]!,
                        otherExpr = sides[1 - s]!
                    if (ts.isPropertyAccessExpression(fieldExpr) && VERSION_FIELDS.has(fieldExpr.name.text) && ts.isNumericLiteral(otherExpr)) {
                        const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf))
                        const op = OP_TEXT[node.operatorToken.kind]!
                        // operator is written as left<op>right; if the field is on the right, mirror it.
                        const mirror: Record<string, string> = {
                            '<': '>',
                            '<=': '>=',
                            '>': '<',
                            '>=': '<=',
                            '===': '===',
                            '!==': '!==',
                            '==': '==',
                            '!=': '!=',
                        }
                        versionGates.push({
                            id: ids.next(),
                            module_id: mod.id,
                            scope_name: scope.name,
                            scope_start_line: scope.startLine,
                            scope_end_line: scope.endLine,
                            field: fieldExpr.name.text,
                            operator: s === 0 ? op : (mirror[op] ?? op),
                            breakpoint: otherExpr.getText(sf),
                            line: pos.line + 1,
                            col: pos.character + 1,
                        })
                        break
                    }
                }
            }
            // sql_emit: SQL-ish string literals inside the SqlBuilders.
            if (isSqlBuilder && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) {
                const text = node.text
                if (looksLikeSql(text)) {
                    const pos = sf.getLineAndCharacterOfPosition(node.getStart(sf))
                    sqlEmits.push({
                        id: ids.next(),
                        module_id: mod.id,
                        scope_name: scope.name,
                        scope_start_line: scope.startLine,
                        scope_end_line: scope.endLine,
                        literal: text,
                        literal_lc: text.toLowerCase(),
                        line: pos.line + 1,
                        col: pos.character + 1,
                    })
                }
            }
            // reference (type roles): an indexed TYPE referenced as a type argument / parameter type /
            // field type. The return-type position is omitted — the producer dimension covers it.
            if (ts.isTypeReferenceNode(node)) {
                const role = typeRefRole(node)
                if (role) {
                    const tn = node.typeName
                    const idTok = ts.isQualifiedName(tn) ? tn.right : tn
                    const ref = resolveToken(idTok)
                    if (ref && ref.symbol_id !== null && ref.member_id === null) {
                        const pos = sf.getLineAndCharacterOfPosition(idTok.getStart(sf))
                        const enc = enclosingDecl(node, declMap)
                        references.push({
                            id: ids.next(),
                            role,
                            ref_name: idTok.text,
                            resolved_symbol_id: ref.symbol_id,
                            resolved_member_id: null,
                            module_id: mod.id,
                            line: pos.line + 1,
                            col: pos.character + 1,
                            enclosing_member_id: enc?.member_id ?? null,
                            enclosing_symbol_id: enc?.symbol_id ?? null,
                        })
                    }
                }
            }
            // reference role='new': an indexed CLASS/symbol constructed via `new X(...)`.
            if (ts.isNewExpression(node)) {
                const expr = node.expression
                const tok = ts.isIdentifier(expr) ? expr : ts.isPropertyAccessExpression(expr) ? expr.name : null
                if (tok) {
                    const ref = resolveToken(tok)
                    if (ref && ref.symbol_id !== null && ref.member_id === null) {
                        const pos = sf.getLineAndCharacterOfPosition(tok.getStart(sf))
                        const enc = enclosingDecl(node, declMap)
                        references.push({
                            id: ids.next(),
                            role: 'new',
                            ref_name: tok.text,
                            resolved_symbol_id: ref.symbol_id,
                            resolved_member_id: null,
                            module_id: mod.id,
                            line: pos.line + 1,
                            col: pos.character + 1,
                            enclosing_member_id: enc?.member_id ?? null,
                            enclosing_symbol_id: enc?.symbol_id ?? null,
                        })
                    }
                }
            }
            // reference role='property': an indexed MEMBER read/written via `x.member` that is NOT
            // a call callee (calls are the `invocation` dimension) — a property access, not a call.
            if (ts.isPropertyAccessExpression(node) && !(ts.isCallExpression(node.parent) && node.parent.expression === node)) {
                const ref = resolveToken(node.name)
                if (ref && ref.member_id !== null) {
                    const pos = sf.getLineAndCharacterOfPosition(node.name.getStart(sf))
                    const enc = enclosingDecl(node, declMap)
                    references.push({
                        id: ids.next(),
                        role: 'property',
                        ref_name: node.name.text,
                        resolved_symbol_id: null,
                        resolved_member_id: ref.member_id,
                        module_id: mod.id,
                        line: pos.line + 1,
                        col: pos.character + 1,
                        enclosing_member_id: enc?.member_id ?? null,
                        enclosing_symbol_id: enc?.symbol_id ?? null,
                    })
                }
            }
            // reference role='brand': a computed property KEY `[source]: T` whose key resolves to an
            // indexed unique-symbol const — the phantom/branded-type markers (src/vocabulary/marks.ts) the
            // compiler discriminates on. The member itself is indexed under the name `[source]`; this row
            // links that brand declaration to the marker symbol, so `--search source --ref-brand` lists
            // every type carrying the brand (and `--location-target brand` resolves the line → the marker).
            if (ts.isComputedPropertyName(node) && ts.isIdentifier(node.expression)) {
                const idTok = node.expression
                const ref = resolveToken(idTok)
                if (ref && ref.symbol_id !== null && ref.member_id === null) {
                    const pos = sf.getLineAndCharacterOfPosition(idTok.getStart(sf))
                    const enc = enclosingDecl(node, declMap)
                    references.push({
                        id: ids.next(),
                        role: 'brand',
                        ref_name: idTok.text,
                        resolved_symbol_id: ref.symbol_id,
                        resolved_member_id: null,
                        module_id: mod.id,
                        line: pos.line + 1,
                        col: pos.character + 1,
                        enclosing_member_id: enc?.member_id ?? null,
                        enclosing_symbol_id: enc?.symbol_id ?? null,
                    })
                }
            }
        })
    }

    // producer: member declarations with a return type that resolves to an indexed symbol
    // (the interface/class the caller gets back). Unresolved, `this`/primitive and self-returns are skipped.
    const typed: { row: RowRef; typeNode: ts.TypeNode }[] = []
    for (const [node, row] of declMap) {
        if (row.member_id === null) continue
        const typeNode = (node as { type?: ts.TypeNode }).type
        if (!typeNode || !ts.isTypeNode(typeNode)) continue
        if (!(
            ts.isMethodDeclaration(node) ||
            ts.isMethodSignatureDeclaration(node) ||
            ts.isGetAccessorDeclaration(node) ||
            ts.isPropertyDeclaration(node) ||
            ts.isPropertySignatureDeclaration(node)
        ))
            continue
        typed.push({ row, typeNode })
    }
    const types = await resolver.checker.getTypeAtLocation(typed.map((t) => t.typeNode))
    const produced = await Promise.all(
        types.map(async (type) => {
            const sym = (await type.getAliasSymbol()) ?? (await type.getSymbol())
            return sym ? resolver.symbolRowOf(sym) : null
        }),
    )
    for (let i = 0; i < typed.length; i++) {
        const { row } = typed[i]!
        const p = produced[i]
        if (p === null || p === undefined || p === row.symbol_id) continue
        producers.push({ member_id: row.member_id!, produces_symbol_id: p })
    }

    return { versionGates, sqlEmits, producers, references }
}

// ── emitted_sql: the asserted SQL snapshots in test + documentation cells ────
// A toMatchInlineSnapshot whose argument reads like SQL. The matching test_block / doc_test_block
// is recovered by the searcher via file + line-containment, so no block FK is stored here.
const SQL_START = /^(select|insert|update|delete|with|create|drop|alter|truncate|begin|commit|rollback|savepoint|merge|set\s)/i
function sqlFromSnapshot(arg: ts.Node): string | null {
    if (!ts.isStringLiteral(arg) && !ts.isNoSubstitutionTemplateLiteral(arg)) return null
    // The snapshot text is the SQL wrapped in quotes (e.g. `"select … from …"`); strip them.
    const cleaned = arg.text.replace(/^\s*"/, '').replace(/"\s*$/, '').trim()
    return SQL_START.test(cleaned) ? cleaned : null
}
export async function extractEmittedSql(ip: IndexProgram, ids: Ids): Promise<EmittedSqlRow[]> {
    const out: EmittedSqlRow[] = []
    const files = ip.relFiles.filter((rel) => rel.endsWith('.test.ts') && cellOf(rel) !== null)
    for (const { rel, sf } of await sourceFilesOf(ip, files)) {
        const cell = cellOf(rel)!
        const first = out.length
        const source: EmittedSqlRow['source'] = cell.connector === 'documentation' ? 'doc' : 'test'
        const visit = (node: ts.Node): void => {
            if (
                ts.isCallExpression(node) &&
                ts.isPropertyAccessExpression(node.expression) &&
                node.expression.name.text === 'toMatchInlineSnapshot' &&
                node.arguments[0]
            ) {
                const sql = sqlFromSnapshot(node.arguments[0]!)
                if (sql) {
                    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
                    out.push({ id: ids.next(), source, file: rel, line, sql })
                }
            }
            node.forEachChild(visit)
        }
        visit(sf)
        // a twin of this file (same database, same text) asserts the same SQL
        const mine = out.slice(first)
        for (const twin of ip.twins.get(rel) ?? []) for (const r of mine) out.push({ ...r, id: ids.next(), file: twin })
    }
    return out
}

// ── todo_marker: ALL // TODO[...] across test files (a plain comment scan) ────
// Captures every // TODO with its bracketed modifier as `tag` (BUG, PERF, … or null for a
// bare // TODO), PLUS the three first-class non-TODO markers stored under their own tag:
// 'NOT-APPLICABLE' (a permanent dialect boundary), 'NOT-SUPPORTED' (the engine / this engine
// version / its build / the driver cannot run it) and 'MOCK-ONLY' (a live test whose
// scenario needs the mock as its input device). --bugs filters to tag='BUG',
// --not-applicable / --not-supported / --mock-only to theirs; the remaining TODO tags are
// indexed for completeness.
export function extractTodoMarkers(ip: IndexProgram, ids: Ids): TodoMarkerRow[] {
    const out: TodoMarkerRow[] = []
    const TODO_RE = /\/\/\s*TODO(?:\s*\[([^\]]*)\])?\s*:?\s*(.*)$/
    // `// NOT-APPLICABLE: <reason>` — a permanent DIALECT BOUNDARY (this cell never runs this test, by
    // design). A FIRST-CLASS marker, NOT a TODO sub-tag (the word "TODO" implies pending work, which is
    // exactly wrong here). Stored under tag='NOT-APPLICABLE' so the searcher classifies it separately
    // from LIMITATION (actionable debt). Matches the audit's NOT_APPLICABLE_REASON (test/lib/audit/reasons.ts).
    const NA_RE = /\/\/\s*NOT-APPLICABLE\s*:\s*(.*)$/
    // `// NOT-SUPPORTED: <reason>` — the EXTERNAL system cannot run it: the engine (at any version,
    // or at this cell's version), its build, or the driver. The API is callable and the library emits
    // the SQL; the runtime rejects or mis-evaluates it. A FIRST-CLASS marker, NOT a TODO sub-tag:
    // nothing in THIS repo re-enables it, only an external upgrade would, so it is not actionable
    // debt. Kept separate from NOT-APPLICABLE (whose boundary is the TYPE SURFACE, and which still
    // runs the test mock-only) and from LIMITATION (which IS closeable here). Matches the audit's
    // NOT_SUPPORTED_REASON (test/lib/audit/reasons.ts).
    const NS_RE = /\/\/\s*NOT-SUPPORTED\s*:\s*(.*)$/
    // `// MOCK-ONLY: <reason>` — why a LIVE, fully-running test asks for
    // `ctx.mockOnlyConnection()`: its SCENARIO needs the mock as an INPUT DEVICE (a value no
    // real driver hands back, an injected fault). A FIFTH first-class marker, stored under
    // tag='MOCK-ONLY'. Deliberately NOT folded into NOT-APPLICABLE: a dialect boundary still
    // validates in the dialects that support it, whereas a mock-only case validates against no
    // engine in ANY cell — merging them would make --not-applicable read a suite-wide
    // construction as per-dialect debt. Matches the audit's MOCK_ONLY_REASON
    // (test/lib/audit/reasons.ts).
    const MOCK_ONLY_RE = /\/\/\s*MOCK-ONLY\s*:\s*(.*)$/
    const files = [...ip.relFiles]
    for (const list of ip.twins.values()) files.push(...list)
    for (const rel of files) {
        // CELLS ONLY. A reason marker means something about a TEST, so it is only ever real
        // under test/db/. Scanning all of test/ swept up the tooling's own prose — the audit
        // checks that DOCUMENT these markers quote them verbatim (`// TODO[BUG]: <reason>`),
        // and every one of those quotes was indexed as a marker. That noise was not harmless:
        // it was the ENTIRE BUG population at times, so the report read as "22 known bugs"
        // when the matrix had none, and `--bugs` / `--not-applicable` listed audit source
        // files instead of tests.
        if (!rel.startsWith('test/db/')) continue
        const lines = readFileSync(rel, 'utf8').split('\n')
        // A reason often does not fit on one line. The marker's text therefore continues into the
        // following `//` lines, up to the first line that is not a comment or that starts another
        // marker — so the indexed `text` is the WHOLE reason. Line-scoped capture used to truncate
        // it at the first newline, which silently broke the name-scoped sections: a marker reading
        // "…the only way to reach the transformValueFromDB arm under test." on its second line was
        // invisible to `--mock-only`/`--bugs` searching that symbol.
        // A commented-out TEST BODY must not be absorbed into the reason. When the body contains
        // `*/` it cannot be block-commented, so it is kept as `//` lines right under the marker —
        // and a pure "keep reading `//` lines" rule would swallow the whole test into `text`,
        // making the marker unreadable in every searcher view. The cells separate the two with a
        // blank line (which already breaks the loop); this is the belt-and-braces stop for when
        // someone forgets it.
        const COMMENTED_CODE = /^(?:test|it|describe)\s*[.(]/
        const continuationFrom = (start: number): string => {
            const parts: string[] = []
            for (let j = start; j < lines.length; j++) {
                const s = lines[j]!.trim()
                if (!s.startsWith('//')) break
                const body = s.slice(2).trim()
                if (TODO_RE.test(s) || NA_RE.test(s) || NS_RE.test(s) || MOCK_ONLY_RE.test(s)) break
                if (COMMENTED_CODE.test(body)) break
                if (body) parts.push(body)
            }
            return parts.join(' ')
        }
        const joinReason = (head: string, start: number): string => {
            const rest = continuationFrom(start)
            return rest ? `${head.trim()} ${rest}`.trim() : head.trim()
        }
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i]!
            const na = line.match(NA_RE)
            if (na) {
                out.push({ id: ids.next(), file: rel, line: i + 1, tag: 'NOT-APPLICABLE', text: joinReason(na[1]!, i + 1), scope: null })
                continue
            }
            const ns = line.match(NS_RE)
            if (ns) {
                out.push({ id: ids.next(), file: rel, line: i + 1, tag: 'NOT-SUPPORTED', text: joinReason(ns[1]!, i + 1), scope: null })
                continue
            }
            const mo = line.match(MOCK_ONLY_RE)
            if (mo) {
                out.push({ id: ids.next(), file: rel, line: i + 1, tag: 'MOCK-ONLY', text: joinReason(mo[1]!, i + 1), scope: null })
                continue
            }
            const m = line.match(TODO_RE)
            if (!m) continue
            const tag = m[1] !== undefined ? m[1].trim() : null
            out.push({ id: ids.next(), file: rel, line: i + 1, tag: tag || null, text: joinReason(m[2]!, i + 1), scope: null })
        }
    }
    return out
}
