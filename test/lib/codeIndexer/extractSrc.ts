// Extract the declaration structure of the library source into index rows.
//
// Covers BOTH:
//   - src/**/*.ts        — the real implementation. Each declaration is tagged
//                          is_public when it is reachable by name through the
//                          package.json `exports` map (so the index can tell
//                          "internal: reach it via the public API" apart from
//                          "doesn't exist").
//   - simplifiedQueryDefinition.ts — the hand-maintained, human-readable map of the
//                          query-building structure (its own 'simplified' pseudo-module).
//                          Only the part between its `// BEGIN` / `// END` markers is
//                          indexed; the trailing `makeCompilerHappy` ValueSource merge
//                          and noop type aliases (compiler scaffolding) fall outside.
//
// The program is the UNIFIED src+test build (see resolve.ts) — owned by build.ts and
// passed in. This module only READS its source files; it does NOT parse anything in
// isolation. While walking it builds the declMap (declaration node → emitted row),
// which the resolver uses to turn name-matches into exact links — here for the
// invocation callees, and in the test/doc extractors for their refs.

import * as ts from 'typescript/ast'
import { SignatureKind, SymbolFlags, TypeFlags } from 'typescript/async'
import type { Type } from 'typescript/async'
import { readFileSync } from 'node:fs'
import { Resolver, isResolveEnabled, sourceFilesOf } from './resolve.js'
import type { DeclMap, IndexProgram } from './resolve.js'
import { SIMPLIFIED_TO_ROOT } from './reconcileSimplified.js'
import type { Access, ConstructsRow, ExportPathRow, HeritageRow, Ids, InvocationRow, MemberRow, ModuleRow, SymbolRow } from './model.js'

export interface SrcExtract {
    modules: ModuleRow[]
    symbols: SymbolRow[]
    members: MemberRow[]
    heritage: HeritageRow[]
    invocations: InvocationRow[]
    constructs: ConstructsRow[]
    exportPaths: ExportPathRow[]
    declMap: DeclMap // declaration node → row, for the ref resolvers downstream
    resolver: Resolver // resolves the refs of the other extractors against declMap
}

// The hand-maintained simplified query API map (a valid .ts). Indexed as its own
// 'simplified' pseudo-module, restricted to its BEGIN/END region.
const SIMPLIFIED = 'src/undistributed/simplifiedQueryDefinition.ts'

// ── public surface: (declaring file, name) pairs reachable through exports ───
interface PublicInfo {
    publicKeys: Set<string> // `${file path key} ${name}`
    moduleSubpath: Map<string, string> // relative path → export subpath ('.' etc.)
    paths: Map<string, Omit<ExportPathRow, 'symbol_id'>[]> // `${file path key} ${name}` → the entries that export it
}

function zoneOf(subpath: string): string {
    const p = subpath.replace(/^\.\//, '')
    if (p === '.' || p === '' || !p.includes('/')) return 'root'
    return p.split('/')[0]!
}

async function computePublic(ip: IndexProgram, entries: { subpath: string; src: string }[]): Promise<PublicInfo> {
    const publicKeys = new Set<string>()
    const moduleSubpath = new Map<string, string>()
    const paths = new Map<string, Omit<ExportPathRow, 'symbol_id'>[]>()
    const { checker } = ip
    const addPath = (key: string, entry: { subpath: string; src: string }): void => {
        const v1 = entry.src.startsWith('src/exports/v1/')
        const list = paths.get(key) ?? []
        if (!list.length) paths.set(key, list)
        if (!list.some((p) => p.subpath === entry.subpath)) list.push({ subpath: entry.subpath, version: v1 ? 'v1' : 'v2', deprecated: v1 ? 1 : 0 })
    }

    for (const entry of entries) {
        const sf = await ip.sourceFile(entry.src)
        if (!sf) continue
        moduleSubpath.set(entry.src, entry.subpath)
        const moduleSym = await checker.getSymbolAtLocation(sf)
        if (!moduleSym) continue
        for (const exp of await checker.getExportsOfModule(moduleSym)) {
            if (exp.name === 'default') continue
            let target = exp
            if (exp.flags & SymbolFlags.Alias) {
                try {
                    target = await checker.getAliasedSymbol(exp)
                } catch {
                    /* keep alias */
                }
            }
            for (const decl of target.declarations) {
                publicKeys.add(`${decl.path} ${target.name}`)
                // also record under the originally-exported name (re-export rename)
                publicKeys.add(`${decl.path} ${exp.name}`)
                addPath(`${decl.path} ${target.name}`, entry)
            }
        }
    }
    return { publicKeys, moduleSubpath, paths }
}

// ── jsdoc / span helpers ────────────────────────────────────────────────────
function jsdocOf(node: ts.Node, sf: ts.SourceFile): string | null {
    const ranges = ts.getLeadingCommentRanges(sf.text, node.getFullStart())
    if (!ranges) return null
    const docs = ranges.filter((r) => sf.text.slice(r.pos, r.pos + 3) === '/**').map((r) => sf.text.slice(r.pos, r.end))
    return docs.length ? docs.join('\n') : null
}

function span(node: ts.Node, sf: ts.SourceFile) {
    const s = sf.getLineAndCharacterOfPosition(node.getStart(sf))
    const e = sf.getLineAndCharacterOfPosition(node.getEnd())
    return { start_line: s.line + 1, start_col: s.character + 1, end_line: e.line + 1, end_col: e.character + 1 }
}

function memberKind(m: ts.ClassElement | ts.TypeElement): string {
    if (ts.isMethodSignatureDeclaration(m) || ts.isMethodDeclaration(m)) return 'method'
    if (ts.isPropertySignatureDeclaration(m) || ts.isPropertyDeclaration(m)) return 'property'
    if (ts.isGetAccessorDeclaration(m)) return 'getter'
    if (ts.isSetAccessorDeclaration(m)) return 'setter'
    if (ts.isIndexSignatureDeclaration(m)) return 'index'
    if (ts.isCallSignatureDeclaration(m)) return 'call'
    if (ts.isConstructSignatureDeclaration(m) || ts.isConstructorDeclaration(m)) return 'construct'
    return 'other'
}

export function memberName(m: ts.ClassElement | ts.TypeElement): string | null {
    const n = (m as { name?: ts.Node }).name
    if (n && (ts.isIdentifier(n) || ts.isStringLiteral(n) || ts.isPrivateIdentifier(n))) return n.text
    // Computed key `[source]: T` — the phantom/branded-type markers (src/vocabulary/marks.ts). Indexed
    // under the bracketed key name `[source]` so the brand shows on its owner's surface; the brand→symbol
    // link is captured separately as a reference (role='brand'). Any identifier-keyed computed property
    // is kept (we index more than we exploit on purpose — the niche is small and uniform).
    if (n && ts.isComputedPropertyName(n) && ts.isIdentifier(n.expression)) return `[${n.expression.text}]`
    const k = memberKind(m)
    if (k === 'index') return '[index]'
    if (k === 'call') return '[call]'
    if (k === 'construct') return '[construct]'
    return null
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
    return ts.canHaveModifiers(node) && (node.getModifiers()?.some((m) => m.kind === kind) ?? false)
}

// The access of a member: its modifier, or `#private` for a # name.
function accessOf(m: ts.Node, name: string): Access {
    if (name.startsWith('#')) return '#private'
    if (hasModifier(m, ts.SyntaxKind.PrivateKeyword)) return 'private'
    if (hasModifier(m, ts.SyntaxKind.ProtectedKeyword)) return 'protected'
    return 'public'
}

function isExported(node: ts.Node): boolean {
    return hasModifier(node, ts.SyntaxKind.ExportKeyword)
}

// The member SIGNATURE only — the declaration up to (but not including) an
// implementation body or property initializer. For a class method we keep
// `foo(a: X): Y`, NOT its body; for an interface member (no body) it's the whole
// text. The body is implementation detail, reachable by opening the member's span
// (start_line..end_line) — storing it here would just be truncated source noise.
function memberSignature(m: ts.Node, sf: ts.SourceFile): string {
    const stop = (m as { body?: ts.Node }).body ?? (m as { initializer?: ts.Node }).initializer
    const raw = stop ? sf.text.slice(m.getStart(sf), stop.getStart(sf)) : m.getText(sf)
    return raw
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/[={]\s*$/, '')
        .trim()
        .slice(0, 400)
}

// Emit members for an interface/class declaration, registering each member NODE in
// the declMap so a `.where()`-style reference can resolve straight to its row.
function emitMembers(
    members: ts.NodeArray<ts.TypeElement | ts.ClassElement>,
    symbolId: number,
    sf: ts.SourceFile,
    out: MemberRow[],
    ids: Ids,
    declMap: DeclMap,
): void {
    for (const m of members) {
        const name = memberName(m)
        if (!name) continue
        const sp = span(m, sf)
        const id = ids.next()
        out.push({
            id,
            symbol_id: symbolId,
            name,
            kind: memberKind(m),
            is_optional: (m as { postfixToken?: ts.Node }).postfixToken?.kind === ts.SyntaxKind.QuestionToken ? 1 : 0,
            is_static: hasModifier(m, ts.SyntaxKind.StaticKeyword) ? 1 : 0,
            // The IMPLEMENTATION declaration (has a body) vs an overload/interface SIGNATURE (none).
            // Lets a search treat the impl's `: any` catch-all as "the whole function", not an overload.
            is_implementation: (m as { body?: ts.Node }).body ? 1 : 0,
            access: accessOf(m, name),
            visibility: 'internal', // provisional — the publics-marking phase sets the real value
            signature: memberSignature(m, sf),
            ...sp,
            jsdoc: jsdocOf(m, sf),
        })
        declMap.set(m, { symbol_id: symbolId, member_id: id })
    }
}

function emitHeritage(node: ts.InterfaceDeclaration | ts.ClassDeclaration, symbolId: number, out: HeritageRow[], sf: ts.SourceFile): void {
    for (const clause of node.heritageClauses ?? []) {
        const relation = clause.token === ts.SyntaxKind.ExtendsKeyword ? 'extends' : 'implements'
        for (const t of clause.types) {
            // `implements X` is a TypeReference in the AST of TypeScript 7, `extends X` an ExpressionWithTypeArguments.
            const expr: ts.Node = ts.isTypeReferenceNode(t) ? t.typeName : t.expression
            const base = ts.isIdentifier(expr)
                ? expr.text
                : ts.isPropertyAccessExpression(expr)
                  ? expr.name.text
                  : ts.isQualifiedName(expr)
                    ? expr.right.text
                    : null
            if (base) out.push({ symbol_id: symbolId, base_name: base, relation, commented: 0, simplified: 0 })
        }
        // Commented-out implements live INSIDE the clause text as /*Name<…>, …*/ —
        // deliberate gaps (types the compiler choked on). The AST drops them, so
        // parse the clause's raw text: strip generic args, then split on commas.
        if (relation === 'implements') {
            for (const block of clause.getText(sf).matchAll(/\/\*([^]*?)\*\//g)) {
                let body = block[1]!
                let prev: string
                do {
                    prev = body
                    body = body.replace(/<[^<>]*>/g, '')
                } while (body !== prev)
                for (const entry of body.split(',')) {
                    const name = entry.trim().match(/^[A-Za-z_$][A-Za-z0-9_$]*/)?.[0]
                    if (name) out.push({ symbol_id: symbolId, base_name: name, relation: 'implements', commented: 1, simplified: 0 })
                }
            }
        }
    }
}

// A type alias can COMPOSE other types — `type AB = A & B`, `type X = AbstractConnection<DB>`,
// `type Y = A & { x: number }`. emitHeritage covers interface/class `extends`/`implements`; this is the
// alias counterpart, so the surface/heritage closure (which follows base_name → symbol.name with no
// relation filter) can flow THROUGH the alias instead of dead-ending on a member-less `type` node — the
// shape every `interface Foo extends AB` / `class C implements AB` relies on. We read the alias's type
// node at its TOP LEVEL only (the same shallow stance emitHeritage takes — head identifiers, no deep
// resolution; multi-hop composition `type ABC = AB & C` resolves through the closure, one alias per hop):
//   - a named constituent (TypeReferenceNode) → a synthetic `extends` edge keyed on its head identifier.
//     Generic ARGUMENTS are dropped (`A<string>`, `A<T>`, `A` all → `A`; `ns.A` → `A`), so the closure
//     reaches that type's declared members regardless of instantiation — the index is name-based and never
//     substitutes type args (a reached member's signature shows `T` as declared, not the resolved type).
//     A generic alias transmitting its parameter to a NAMED base (`type AB<T> = A<T> & B<T>`) still links
//     to A/B. Edges to TS-lib / unindexed names (`Partial`, `Array`, …) join nothing downstream — a
//     harmless no-op.
//   - a BARE TYPE PARAMETER used as a constituent (`type W<T> = T & Extra`) is SKIPPED: `T` is not a
//     declared symbol, so what it contributes is unresolvable by a name-based index (it would need
//     per-use-site instantiation, which we deliberately don't do), and an edge to `T` could falsely join a
//     same-named real symbol. The named parts (`Extra`) still resolve.
//   - an inline object type (TypeLiteralNode) → its members, emitted onto the alias itself, so the part
//     that has no name still contributes its surface.
// Nested intersections are flattened; any other shape (union, mapped, conditional, keyword, indexed
// access, …) carries no statically-knowable base/member set here and is left alone.
function emitAliasComposition(
    node: ts.TypeAliasDeclaration,
    symbolId: number,
    members: MemberRow[],
    heritage: HeritageRow[],
    ids: Ids,
    sf: ts.SourceFile,
    declMap: DeclMap,
): void {
    const typeParams = new Set((node.typeParameters ?? []).map((p) => p.name.text))
    const unwrap = (t: ts.TypeNode): ts.TypeNode => {
        while (ts.isParenthesizedTypeNode(t)) t = t.type
        return t
    }
    const parts: ts.TypeNode[] = []
    const collect = (t: ts.TypeNode): void => {
        const u = unwrap(t)
        if (ts.isIntersectionTypeNode(u)) u.types.forEach(collect)
        else parts.push(u)
    }
    collect(node.type)
    for (const part of parts) {
        if (ts.isTypeReferenceNode(part)) {
            const tn = part.typeName
            const base = ts.isIdentifier(tn) ? tn.text : tn.right.text // EntityName = Identifier | QualifiedName
            if (typeParams.has(base)) continue // a bare type parameter, not a declared type — unresolvable by name
            heritage.push({ symbol_id: symbolId, base_name: base, relation: 'extends', commented: 0, simplified: 0 })
        } else if (ts.isTypeLiteralNode(part)) {
            emitMembers(part.members, symbolId, sf, members, ids, declMap)
        }
    }
}

// Walk one source file's full AST recording call sites as edges `enclosing-scope →
// callee`. Enclosing scope is the nearest NAMED function / method / accessor / class;
// module top-level when none. callee_name is the literal identifier/member name (the
// name-based fallback); the callee token is also checker-resolved to its declaration
// row (resolved_*_id) so the call edge is exact, not just a name match.
async function walkInvocations(
    sf: ts.SourceFile,
    moduleId: number,
    ids: Ids,
    out: InvocationRow[],
    resolver: Resolver,
    sqlBuilder: SqlBuilderOfIndex | undefined,
    operationNames: ReadonlySet<string>,
): Promise<void> {
    interface Scope {
        name: string | null
        kind: string
        startLine: number | null
        endLine: number | null
    }
    const stack: Scope[] = []

    const nearestNamed = (): Scope => {
        for (let i = stack.length - 1; i >= 0; i--) {
            if (stack[i]!.name) return stack[i]!
        }
        return { name: null, kind: 'top', startLine: null, endLine: null }
    }

    // The callee {token, name}: identifier for a plain call, the member-name node for
    // a method call. The token is what we hand the resolver. element-access /
    // parenthesised callees are skipped (no static name).
    const calleeOf = (expr: ts.Expression): { token: ts.Node; name: string } | null => {
        if (ts.isIdentifier(expr)) return { token: expr, name: expr.text }
        if (ts.isPropertyAccessExpression(expr)) return { token: expr.name, name: expr.name.text }
        return null
    }

    // The rows of the file, their callee tokens resolved in one batch once the walk is done.
    const rows: InvocationRow[] = []
    const tokens: ts.Node[] = []
    const tokenRows: InvocationRow[] = []
    const push = (name: string, kind: InvocationRow['kind'], at: ts.Node, resolveTok: ts.Node | null): InvocationRow => {
        const sc = nearestNamed()
        const pos = sf.getLineAndCharacterOfPosition(at.getStart(sf))
        const row: InvocationRow = {
            id: ids.next(),
            module_id: moduleId,
            caller_name: sc.name,
            caller_kind: sc.kind,
            caller_start_line: sc.startLine,
            caller_end_line: sc.endLine,
            callee_name: name,
            kind,
            line: pos.line + 1,
            col: pos.character + 1,
            resolved_symbol_id: null,
            resolved_member_id: null,
        }
        rows.push(row)
        if (resolveTok) {
            tokens.push(resolveTok)
            tokenRows.push(row)
        }
        return row
    }
    // The keyof bridge: candidate operation names, checked once the walk is done.
    const operations: { row: InvocationRow; arg: ts.StringLiteralLikeNode; call: ts.CallExpression | ts.NewExpression; index: number }[] = []

    const record = (callee: { token: ts.Node; name: string } | null, kind: InvocationRow['kind'], node: ts.Node): void => {
        if (!callee) return
        push(callee.name, kind, node, callee.token)
    }

    const scopeFor = (node: ts.Node): Scope | null => {
        // The enclosing scope's full span = the function/method/class the agent
        // should READ to see how the callee is used in context.
        const named = (name: string | null, kind: string): Scope => {
            const s = sf.getLineAndCharacterOfPosition(node.getStart(sf))
            const e = sf.getLineAndCharacterOfPosition(node.getEnd())
            return { name, kind, startLine: s.line + 1, endLine: e.line + 1 }
        }
        if (ts.isFunctionDeclaration(node)) return named(node.name?.text ?? null, 'function')
        if (ts.isMethodDeclaration(node)) return named(memberName(node), 'method')
        if (ts.isConstructorDeclaration(node)) return named('constructor', 'constructor')
        if (ts.isGetAccessorDeclaration(node)) return named(ts.isIdentifier(node.name) ? node.name.text : null, 'getter')
        if (ts.isSetAccessorDeclaration(node)) return named(ts.isIdentifier(node.name) ? node.name.text : null, 'setter')
        if (ts.isClassDeclaration(node)) return named(node.name?.text ?? null, 'class')
        if (ts.isFunctionExpression(node)) return named(node.name?.text ?? null, 'function')
        if (ts.isArrowFunction(node)) return named(null, 'arrow')
        return null
    }

    const visit = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
            const callee = calleeOf(node.expression)
            record(callee, ts.isPropertyAccessExpression(node.expression) ? 'method' : 'call', node)
            // keyof-dispatch bridge (CODE_INDEXER.md, pattern 1): a string argument that names an
            // operation of the SqlBuilder; kept only if its contextual type admits it (below).
            node.arguments.forEach((arg, index) => {
                for (const lit of operationLiterals(arg, operationNames))
                    operations.push({ row: push(lit.text, 'operation', node, null), arg: lit, call: node, index })
            })
        } else if (ts.isNewExpression(node)) {
            record(calleeOf(node.expression), 'new', node)
            node.arguments?.forEach((arg, index) => {
                for (const lit of operationLiterals(arg, operationNames))
                    operations.push({ row: push(lit.text, 'operation', node, null), arg: lit, call: node, index })
            })
        }
        const sc = scopeFor(node)
        if (sc) stack.push(sc)
        node.forEachChild(visit)
        if (sc) stack.pop()
    }
    visit(sf)
    const resolved = await resolver.resolveMany(tokens)
    for (let i = 0; i < tokenRows.length; i++) {
        const r = resolved[i]
        tokenRows[i]!.resolved_symbol_id = r?.symbol_id ?? null
        tokenRows[i]!.resolved_member_id = r?.member_id ?? null
    }
    // An operation name is an edge when the parameter it is passed to is typed with names of operations
    // (a `keyof` of an interface of SqlBuilder.ts, or a union of them) and the SqlBuilder has it: the
    // edge resolves to that member of the SqlBuilder.
    // A --no-resolve build keeps every candidate, name-only, without asking the checker.
    const rejected = new Set<InvocationRow>()
    if (isResolveEnabled())
        await Promise.all(
            operations.map(async ({ row, arg, call, index }) => {
                const member = sqlBuilder ? await operationMember(resolver, sqlBuilder, arg, call, index) : null
                if (member) row.resolved_member_id = member
                else rejected.add(row)
            }),
        )
    for (const row of rows) if (!rejected.has(row)) out.push(row)
}

// The string literals an argument may pass as the name of an operation: the argument itself, or each
// branch of a conditional (`reject ? 'yearMonthWithRejecting' : 'yearMonthWith'`), through
// parentheses, whose text is the name of a method of an interface of SqlBuilder.ts. The condition is
// not a candidate: in `operation === 'until' ? 'zonedUntil' : …` the `'until'` is compared, not passed.
// Each literal is still checked against its contextual type.
function operationLiterals(arg: ts.Expression, operationNames: ReadonlySet<string>): ts.StringLiteralLikeNode[] {
    const out: ts.StringLiteralLikeNode[] = []
    const visit = (e: ts.Expression): void => {
        if (ts.isParenthesizedExpression(e)) visit(e.expression)
        else if (ts.isConditionalExpression(e)) {
            visit(e.whenTrue)
            visit(e.whenFalse)
        } else if (ts.isStringLiteralLikeNode(e) && operationNames.has(e.text)) out.push(e)
    }
    visit(arg)
    return out
}

// The type of the SqlBuilder in the program of one extractSrc, with what is learned of the types of that
// program's checker (an id of a type names nothing in another program)
interface SqlBuilderOfIndex {
    readonly type: Type
    // Whether every text of a type (by its id) names a member of the SqlBuilder: once per type
    readonly onlyMembersByType: Map<number, Promise<boolean>>
}

// Whether every text of a type (a literal, or a union of literals with undefined or null) names a member
// of the SqlBuilder, by the type the checker resolves
function namesOnlyMembers(checker: Resolver['checker'], sqlBuilder: SqlBuilderOfIndex, type: Type, parts: readonly Type[]): Promise<boolean> {
    const { onlyMembersByType } = sqlBuilder
    let known = onlyMembersByType.get(type.id)
    if (!known) {
        known = (async () => {
            let texts = 0
            for (const part of parts) {
                if (part.isStringLiteralType()) {
                    texts++
                    if (!(await checker.getPropertyOfType(sqlBuilder.type, part.value))) return false
                } else if (!(part.flags & (TypeFlags.Undefined | TypeFlags.Null))) {
                    return false
                }
            }
            return texts > 0
        })()
        onlyMembersByType.set(type.id, known)
    }
    return known
}

// The member of the SqlBuilder an operation name passed as `arg` (argument `index` of `call`) dispatches
// to, when the contextual type of `arg` admits that very name (a literal, or a union of literals,
// possibly the constraint of a type parameter).
async function operationMember(
    resolver: Resolver,
    sqlBuilder: SqlBuilderOfIndex,
    arg: ts.StringLiteralLikeNode,
    call: ts.CallExpression | ts.NewExpression,
    index: number,
): Promise<number | null> {
    const { checker } = resolver
    let type = await checker.getContextualType(arg)
    if (type?.isTypeParameter()) type = await checker.getBaseConstraintOfType(type)
    if (!type) return null
    const parts = type.isUnionType() ? await type.getTypes() : [type]
    if (!parts.some((t) => t.isStringLiteralType() && t.value === arg.text)) return null
    // A text of a union of its own may name a field or a unit that is also an operation (`'day' | 'hour'`):
    // it is one when every text of the type names a member of the SqlBuilder (a keyof of its interfaces,
    // as the checker resolves it) or the parameter receives an operation by its name
    const parameter = (await (await checker.getResolvedSignature(call)).getParameters())[index]
    if (!/operation/i.test(parameter?.name ?? '') && !(await namesOnlyMembers(checker, sqlBuilder, type, parts))) return null
    const prop = await checker.getPropertyOfType(sqlBuilder.type, arg.text)
    if (!prop) return null
    return (await resolver.rowOfSymbol(prop))?.member_id ?? null
}

// Walk one source file's top-level (and namespace) declarations. `inRange`, when
// given (the simplified master), keeps only declarations inside the BEGIN/END region.
function walkModule(
    sf: ts.SourceFile,
    moduleId: number,
    pub: PublicInfo,
    ids: Ids,
    symbols: SymbolRow[],
    members: MemberRow[],
    heritage: HeritageRow[],
    declMap: DeclMap,
    exportPaths: ExportPathRow[],
    consts: { id: number; decl: ts.VariableDeclaration }[],
    inRange?: (line: number) => boolean,
): void {
    const filePath = sf.path
    const isPublicName = (name: string): boolean => pub.publicKeys.has(`${filePath} ${name}`)
    const addPaths = (id: number, name: string): void => {
        for (const p of pub.paths.get(`${filePath} ${name}`) ?? []) exportPaths.push({ symbol_id: id, ...p })
    }
    const accept = (node: ts.Node): boolean => !inRange || inRange(sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1)

    const visit = (node: ts.Node): void => {
        let name: string | null = null
        let kind: string | null = null
        let decl: ts.InterfaceDeclaration | ts.ClassDeclaration | null = null
        let aliasNode: ts.TypeAliasDeclaration | null = null

        if (ts.isInterfaceDeclaration(node)) {
            name = node.name.text
            kind = 'interface'
            decl = node
        } else if (ts.isClassDeclaration(node) && node.name) {
            name = node.name.text
            kind = 'class'
            decl = node
        } else if (ts.isTypeAliasDeclaration(node)) {
            name = node.name.text
            kind = 'type'
            aliasNode = node
        } else if (ts.isEnumDeclaration(node)) {
            name = node.name.text
            kind = 'enum'
        } else if (ts.isFunctionDeclaration(node) && node.name) {
            name = node.name.text
            kind = 'function'
        } else if (ts.isModuleDeclaration(node) && node.body && ts.isModuleBlock(node.body)) {
            node.body.statements.forEach(visit) // descend into namespaces
            return
        } else if (ts.isVariableStatement(node)) {
            if (!accept(node)) return
            for (const d of node.declarationList.declarations) {
                if (ts.isIdentifier(d.name)) {
                    const vn = d.name.text
                    const sp = span(node, sf)
                    const id = ids.next()
                    symbols.push({
                        id,
                        module_id: moduleId,
                        name: vn,
                        kind: 'const',
                        is_abstract: 0,
                        is_exported: isExported(node) ? 1 : 0,
                        is_public: isPublicName(vn) ? 1 : 0,
                        is_public_surface: 0, // provisional — set by the publics-marking phase
                        exported_name: isPublicName(vn) ? vn : null,
                        ...sp,
                        jsdoc: jsdocOf(node, sf),
                    })
                    // Register the VariableDeclaration node (what the symbol resolves to), not the statement.
                    declMap.set(d, { symbol_id: id, member_id: null })
                    addPaths(id, vn)
                    if (d.initializer && ts.isCallExpression(d.initializer)) consts.push({ id, decl: d })
                }
            }
            return
        }

        if (!name || !kind || !accept(node)) return
        const sp = span(node, sf)
        const symId = ids.next()
        symbols.push({
            id: symId,
            module_id: moduleId,
            name,
            kind,
            is_abstract: kind === 'class' && hasModifier(node, ts.SyntaxKind.AbstractKeyword) ? 1 : 0,
            is_exported: isExported(node) ? 1 : 0,
            is_public: isPublicName(name) ? 1 : 0,
            is_public_surface: 0, // provisional — set by the publics-marking phase
            exported_name: isPublicName(name) ? name : null,
            ...sp,
            jsdoc: jsdocOf(node, sf),
        })
        declMap.set(node, { symbol_id: symId, member_id: null })
        addPaths(symId, name)
        if (decl) {
            emitMembers(decl.members, symId, sf, members, ids, declMap)
            emitHeritage(decl, symId, heritage, sf)
        } else if (aliasNode) {
            emitAliasComposition(aliasNode, symId, members, heritage, ids, sf, declMap)
        }
    }

    sf.statements.forEach(visit)
}

// BEGIN/END region of the simplified master → predicate "is this line inside it?".
// The master uses page-less `// BEGIN` / `// END` markers; everything outside (the
// makeCompilerHappy ValueSource merge + noop aliases) is compiler scaffolding.
function masterRange(sf: ts.SourceFile): (line: number) => boolean {
    const lines = sf.text.split('\n')
    let begin = 0,
        end = lines.length + 1
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i]!.trim()
        if (t === '// BEGIN') begin = i + 1
        else if (t === '// END') {
            end = i + 1
            break
        }
    }
    return (line: number) => line > begin && line < end
}

export async function extractSrc(ip: IndexProgram, ids: Ids): Promise<SrcExtract> {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
        exports: Record<string, { types?: string } | string>
    }
    const entries: { subpath: string; src: string }[] = []
    for (const [subpath, val] of Object.entries(pkg.exports)) {
        if (subpath.includes('*') || subpath === './package.json') continue
        const types = typeof val === 'string' ? undefined : val.types
        if (!types) continue
        entries.push({ subpath, src: 'src/' + types.replace(/^\.\//, '').replace(/\.d\.ts$/, '.ts') })
    }
    const pub = await computePublic(ip, entries)

    const modules: ModuleRow[] = []
    const symbols: SymbolRow[] = []
    const members: MemberRow[] = []
    const heritage: HeritageRow[] = []
    const invocations: InvocationRow[] = []
    const exportPaths: ExportPathRow[] = []
    const consts: { id: number; decl: ts.VariableDeclaration }[] = []
    const declMap: DeclMap = new Map()

    // The src/ files we index (the master is one of them, special-cased below).
    interface SrcFile {
        sf: ts.SourceFile
        rel: string
        area: string
        moduleId: number
        isMaster: boolean
    }
    const srcFiles: SrcFile[] = []

    // Pass 1 — modules + symbols/members/heritage + declMap, over every src/ file.
    const indexedPaths = new Set<string>()
    for (const { rel, sf } of await sourceFilesOf(
        ip,
        ip.relFiles.filter((r) => r.startsWith('src/')),
    )) {
        indexedPaths.add(sf.path)
        const isMaster = rel === SIMPLIFIED
        const after = rel.slice('src/'.length)
        const area = isMaster ? 'simplified' : after.includes('/') ? after.split('/')[0]! : 'root'
        const subpath = isMaster ? null : (pub.moduleSubpath.get(rel) ?? null)
        const moduleId = ids.next()
        modules.push({
            id: moduleId,
            path: rel,
            area,
            is_public: subpath ? 1 : 0,
            export_subpath: subpath,
            zone: isMaster ? 'simplified' : subpath ? zoneOf(subpath) : null,
        })
        srcFiles.push({ sf, rel, area, moduleId, isMaster })
        // The master: empty public surface (its names live in its own pseudo-namespace),
        // restricted to the BEGIN/END region.
        if (isMaster) {
            const simpPub: PublicInfo = { publicKeys: new Set(), moduleSubpath: new Map(), paths: new Map() }
            walkModule(sf, moduleId, simpPub, ids, symbols, members, heritage, declMap, exportPaths, [], masterRange(sf))
        } else {
            walkModule(sf, moduleId, pub, ids, symbols, members, heritage, declMap, exportPaths, consts)
        }
    }

    // Pass 2 — the LIBRARY-INTERNAL call graph (for the private→public chain), now
    // that declMap is complete so callees resolve. The simplified master has no runtime,
    // so it is excluded to keep the graph to real library code.
    const resolver = new Resolver(ip.checker, declMap, indexedPaths)
    const sqlBuilderType = await interfaceType(ip, declMap, symbols, modules, 'src/sqlBuilders/SqlBuilder.ts', 'SqlBuilder')
    const sqlBuilder: SqlBuilderOfIndex | undefined = sqlBuilderType && { type: sqlBuilderType, onlyMembersByType: new Map() }
    const operationNames = methodsOfModule(symbols, members, modules, 'src/sqlBuilders/SqlBuilder.ts')
    for (const { sf, area, moduleId } of srcFiles) {
        if (area === 'simplified') continue
        await walkInvocations(sf, moduleId, ids, invocations, resolver, sqlBuilder, operationNames)
    }

    // A constant whose type has a construct signature that returns an indexed class constructs it
    // (`const SelectQueryBuilderOf = facadeConstructorOf(SelectQueryBuilder)`).
    const constructs: ConstructsRow[] = []
    const constTypes = isResolveEnabled() ? await ip.checker.getTypeAtLocation(consts.map((c) => c.decl.name)) : []
    await Promise.all(
        consts.map(async (c, i) => {
            if (!constTypes[i]) return
            const signatures = await ip.checker.getSignaturesOfType(constTypes[i], SignatureKind.Construct)
            if (!signatures.length) return
            const sym = await (await ip.checker.getReturnTypeOfSignature(signatures[0]!)).getSymbol()
            const cls = sym ? await resolver.symbolRowOf(sym) : null
            if (cls !== null && cls !== c.id) constructs.push({ symbol_id: c.id, class_symbol_id: cls })
        }),
    )
    constructs.sort((a, b) => a.symbol_id - b.symbol_id)

    // ── publics-marking phase ────────────────────────────────────────────────
    // Now that every symbol and member is known, derive the public-surface flags in
    // one place. RULE (per the architecture): only functions exposed by a PUBLIC
    // INTERFACE are public. A public interface is an `interface` that is directly
    // exported (is_public) OR lives in the fluent-API area 'expressions' / the curated
    // 'simplified' map — reached through the public connection methods even though the
    // module itself isn't directly importable. From that:
    //   symbol.is_public_surface = directly importable OR is such an interface.
    //   member.visibility = 'public'      (declared on a public interface — the contract),
    //                       'public_impl' (a CLASS method whose name a public interface
    //                                      exposes — public by implementation),
    //                       'internal'    (declared on no public interface, e.g. addOrderBy).
    const areaById = new Map<number, string>(modules.map((m) => [m.id, m.area]))
    const isPublicIface = (s: SymbolRow): boolean => {
        if (s.kind !== 'interface') return false
        if (s.is_public === 1) return true
        const area = areaById.get(s.module_id)
        return area === 'expressions' || area === 'simplified'
    }
    const publicIfaceIds = new Set<number>()
    for (const s of symbols) {
        const pubIface = isPublicIface(s)
        s.is_public_surface = s.is_public === 1 || pubIface ? 1 : 0
        if (pubIface) publicIfaceIds.add(s.id)
    }
    // public_impl: a class member, not private nor protected, whose name a public interface of the
    // class's heritage closure declares (extends/implements, commented implements included: they are
    // the contract the compiler couldn't check), or a simplified def the class realizes (its root class
    // in SIMPLIFIED_TO_ROOT or a descendant of it); or any such member of a class the package exports, or
    // of a class one of those extends, or of a class of typeSystem/: a value source is an instance of the
    // class of its data type, so the methods of IntType, of IfType and of their bases are what the user calls.
    const membersOf = new Map<number, Set<string>>()
    for (const mb of members) {
        const set = membersOf.get(mb.symbol_id) ?? new Set<string>()
        if (!set.size) membersOf.set(mb.symbol_id, set)
        set.add(mb.name)
    }
    const real = symbols.filter((s) => areaById.get(s.module_id) !== 'simplified')
    const byName = new Map<string, SymbolRow[]>()
    for (const s of real) {
        const l = byName.get(s.name) ?? []
        if (!l.length) byName.set(s.name, l)
        l.push(s)
    }
    const basesOf = new Map<number, SymbolRow[]>()
    for (const h of heritage) {
        const l = basesOf.get(h.symbol_id) ?? []
        if (!l.length) basesOf.set(h.symbol_id, l)
        l.push(...(byName.get(h.base_name) ?? []))
    }
    const simplifiedByName = new Map<string, SymbolRow>()
    for (const s of symbols) if (areaById.get(s.module_id) === 'simplified' && publicIfaceIds.has(s.id)) simplifiedByName.set(s.name, s)
    const rootDefs = new Map<string, string[]>() // root class name → the simplified defs it realizes
    for (const [def, root] of Object.entries(SIMPLIFIED_TO_ROOT)) {
        const l = rootDefs.get(root) ?? []
        if (!l.length) rootDefs.set(root, l)
        l.push(def)
    }
    const publicNamesOfClass = (cls: SymbolRow): Set<string> => {
        const names = new Set<string>()
        const seen = new Set<number>([cls.id])
        const stack = [cls]
        while (stack.length) {
            const s = stack.pop()!
            if (publicIfaceIds.has(s.id)) for (const n of membersOf.get(s.id) ?? []) names.add(n)
            for (const def of rootDefs.get(s.name) ?? []) {
                const d = simplifiedByName.get(def)
                if (d) for (const n of membersOf.get(d.id) ?? []) names.add(n)
            }
            for (const b of basesOf.get(s.id) ?? [])
                if (!seen.has(b.id)) {
                    seen.add(b.id)
                    stack.push(b)
                }
        }
        return names
    }
    // A member declared on a base class is public by implementation when a class that inherits it
    // exposes its name: the names of a class are those of itself and of every class that extends it.
    const ownNamesById = new Map<number, Set<string>>()
    for (const s of real) if (s.kind === 'class') ownNamesById.set(s.id, publicNamesOfClass(s))
    const childrenOf = new Map<number, number[]>()
    for (const [id, bases] of basesOf)
        for (const b of bases) {
            if (b.kind !== 'class' || !ownNamesById.has(id)) continue
            const l = childrenOf.get(b.id) ?? []
            if (!l.length) childrenOf.set(b.id, l)
            l.push(id)
        }
    const publicNamesById = new Map<number, Set<string>>()
    for (const id of ownNamesById.keys()) {
        const names = new Set<string>()
        const seen = new Set<number>([id])
        const down = [id]
        while (down.length) {
            const c = down.pop()!
            for (const n of ownNamesById.get(c) ?? []) names.add(n)
            for (const k of childrenOf.get(c) ?? [])
                if (!seen.has(k)) {
                    seen.add(k)
                    down.push(k)
                }
        }
        publicNamesById.set(id, names)
    }
    const exportedClassIds = new Set<number>()
    const stack = real.filter((s) => s.kind === 'class' && (s.is_public === 1 || areaById.get(s.module_id) === 'typeSystem'))
    for (const s of stack) exportedClassIds.add(s.id)
    while (stack.length) {
        const s = stack.pop()!
        for (const b of basesOf.get(s.id) ?? [])
            if (b.kind === 'class' && !exportedClassIds.has(b.id)) {
                exportedClassIds.add(b.id)
                stack.push(b)
            }
    }
    for (const mb of members) {
        mb.visibility = publicIfaceIds.has(mb.symbol_id)
            ? 'public'
            : mb.access === 'public' && (exportedClassIds.has(mb.symbol_id) || publicNamesById.get(mb.symbol_id)?.has(mb.name))
              ? 'public_impl'
              : 'internal'
    }

    for (const s of symbols) resolver.knownNames.add(s.name)
    for (const mb of members) resolver.knownNames.add(mb.name)

    return { modules, symbols, members, heritage, invocations, constructs, exportPaths, declMap, resolver }
}

// The declared type of an interface of a module, to look its properties up.
// The names of the methods declared in the interfaces of a module (the operations and the other members
// of the SqlBuilder are the methods of the interfaces of SqlBuilder.ts)
function methodsOfModule(symbols: SymbolRow[], members: MemberRow[], modules: ModuleRow[], path: string): Set<string> {
    const mod = modules.find((m) => m.path === path)
    const ids = new Set(symbols.filter((s) => mod && s.module_id === mod.id && s.kind === 'interface').map((s) => s.id))
    return new Set(members.filter((m) => ids.has(m.symbol_id) && m.kind === 'method').map((m) => m.name))
}

async function interfaceType(
    ip: IndexProgram,
    declMap: DeclMap,
    symbols: SymbolRow[],
    modules: ModuleRow[],
    path: string,
    name: string,
): Promise<Type | undefined> {
    const mod = modules.find((m) => m.path === path)
    const sym = mod && symbols.find((s) => s.module_id === mod.id && s.name === name)
    if (!sym) return undefined
    for (const [node, row] of declMap) {
        if (row.symbol_id === sym.id && row.member_id === null && ts.isInterfaceDeclaration(node)) return ip.checker.getTypeAtLocation(node.name)
    }
    return undefined
}
