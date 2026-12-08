// The rules of ts-sql-query that oxlint has no rule for, as a JS plugin of oxlint (.oxlintrc.json, `jsPlugins`).
// Each message says what to do and why, so whoever reads it (a person or an agent) can fix the code without looking
// for the rule. What each rule checks, its exceptions and its tests: README.md next to this file.
//
// oxlint loads this file as it is (Node strips the types), so it imports nothing: no module of the repository, no
// `.js` that should resolve to a `.ts`.

interface Node {
    readonly type: string
    readonly parent?: Node | null
    readonly name?: string
    readonly value?: unknown
    readonly raw?: string
    readonly kind?: string
    readonly computed?: boolean
    readonly static?: boolean
    readonly declare?: boolean
    readonly accessibility?: string | null
    readonly operator?: string
    readonly callee?: Node
    readonly object?: Node
    readonly property?: Node
    readonly arguments?: readonly Node[]
    readonly argument?: Node | null
    readonly expression?: Node | boolean
    readonly declaration?: Node | null
    readonly declarations?: readonly Node[]
    readonly init?: Node | null
    readonly id?: Node | null
    readonly key?: Node
    readonly left?: Node
    readonly right?: Node
    readonly test?: Node
    readonly update?: Node | null
    readonly consequent?: Node
    readonly alternate?: Node | null
    readonly elements?: readonly (Node | null)[]
    readonly properties?: readonly Node[]
    readonly expressions?: readonly Node[]
    readonly quasis?: readonly Node[]
    readonly body?: Node | readonly Node[]
    readonly typeAnnotation?: Node | null
    readonly elementType?: Node
    readonly typeName?: Node
    readonly typeArguments?: { readonly params: readonly Node[] } | null
    readonly superClass?: Node | null
    readonly imported?: Node
}

interface Definition {
    readonly type: string
    readonly name: Node
    readonly node: Node
}

interface Reference {
    readonly init?: boolean
    isWrite(): boolean
}

interface Variable {
    readonly defs: readonly Definition[]
    readonly references: readonly Reference[]
}

interface Scope {
    readonly set: ReadonlyMap<string, Variable>
    readonly upper: Scope | null
}

interface RuleContext {
    readonly filename: string
    readonly options: readonly unknown[]
    readonly sourceCode: { getScope(node: Node): Scope; getText(node: Node): string }
    report(diagnostic: { node: Node; message: string }): void
}

type Visitor = Record<string, (node: Node) => void>

interface Rule {
    readonly meta: { readonly type: 'problem' | 'suggestion'; readonly docs: { readonly description: string }; readonly schema?: unknown }
    create(context: RuleContext): Visitor
}

function unwrap(node: Node): Node {
    let current = node
    while (
        current.type === 'TSAsExpression' ||
        current.type === 'TSSatisfiesExpression' ||
        current.type === 'TSNonNullExpression' ||
        current.type === 'TSTypeAssertion' ||
        current.type === 'TSInstantiationExpression' ||
        current.type === 'ParenthesizedExpression'
    ) {
        current = current.expression as Node
    }
    return current
}

function variableOf(context: RuleContext, identifier: Node): Variable | undefined {
    let scope: Scope | null = context.sourceCode.getScope(identifier)
    while (scope) {
        const variable = scope.set.get(identifier.name!)
        if (variable) {
            // A global of the environment (Map, process) is a variable without a definition
            return variable.defs.length > 0 ? variable : undefined
        }
        scope = scope.upper
    }
    return undefined
}

function isFunction(node: Node | null | undefined): boolean {
    return !!node && (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression')
}

/** The name of a member, written `x.name` or `x['name']` (a literal text, also a template without expressions) */
function memberName(node: Node): string | undefined {
    if (node.type !== 'MemberExpression') {
        return undefined
    }
    if (!node.computed) {
        return node.property!.name
    }
    return literalTextOf(node.property!)
}

/** The text of a literal text or of a template without expressions */
function literalTextOf(node: Node): string | undefined {
    const current = unwrap(node)
    if (current.type === 'Literal' && typeof current.value === 'string') {
        return current.value
    }
    if (current.type === 'TemplateLiteral' && current.expressions!.length === 0) {
        const cooked = (current.quasis![0]?.value as { cooked?: unknown } | undefined)?.cooked
        return typeof cooked === 'string' ? cooked : undefined
    }
    return undefined
}

function isCallOf(node: Node, object: string, properties: readonly string[]): boolean {
    if (node.type !== 'CallExpression') {
        return false
    }
    const callee = unwrap(node.callee!)
    const name = memberName(callee)
    return name !== undefined && properties.includes(name) && unwrap(callee.object!).type === 'Identifier' && unwrap(callee.object!).name === object
}

// export *

const noExportAll: Rule = {
    meta: { type: 'problem', docs: { description: 'No `export *`: a re-export lists its names' } },
    create(context) {
        return {
            ExportAllDeclaration(node) {
                context.report({
                    node,
                    message:
                        '`export *` re-exports whatever the module adds later, an implementation detail too: list the names, `export { A, type B } from \'…\'` (CLAUDE.md, "Adding a public symbol or file").',
                })
            },
        }
    },
}

// Callbacks of arrays

const ARRAY_CALLBACK_METHODS = [
    'map',
    'filter',
    'some',
    'every',
    'find',
    'findIndex',
    'findLast',
    'findLastIndex',
    'reduce',
    'reduceRight',
    'forEach',
    'flatMap',
]

const noArrayCallback: Rule = {
    meta: { type: 'suggestion', docs: { description: 'No callback of an array method written as a function: an indexed loop' } },
    create(context) {
        return {
            CallExpression(node) {
                const name = memberName(unwrap(node.callee!))
                // Array.from(items, (item) => …) maps with a callback too
                const isArrayFromWithCallback = isCallOf(node, 'Array', ['from']) && isFunction(node.arguments![1])
                if (!isArrayFromWithCallback && (name === undefined || !ARRAY_CALLBACK_METHODS.includes(name) || !isFunction(node.arguments![0]))) {
                    return
                }
                context.report({
                    node,
                    message: `\`${isArrayFromWithCallback ? 'Array.from' : '.' + name}(…)\` with a callback creates a function on each call, garbage on the code the library runs on each query: write an indexed \`for\` loop (\`for (let i = 0, length = a.length; i < length; i++)\`) (CLAUDE.md, "The code of src/ has no async nor await").`,
                })
            },
        }
    },
}

// for…of over an array

function isArrayType(type: Node | null | undefined): boolean {
    if (!type) {
        return false
    }
    if (type.type === 'TSTypeAnnotation') {
        return isArrayType(type.typeAnnotation)
    }
    if (type.type === 'TSArrayType' || type.type === 'TSTupleType') {
        return true
    }
    if (type.type === 'TSTypeOperator' && type.operator === 'readonly') {
        return isArrayType(type.typeAnnotation)
    }
    if (type.type === 'TSTypeReference') {
        const name = type.typeName!.name
        return name === 'Array' || name === 'ReadonlyArray'
    }
    return false
}

function isArrayValue(node: Node | null | undefined): boolean {
    if (!node) {
        return false
    }
    const value = unwrap(node)
    // Not a string: `for…of` reads it by code points, an indexed loop by UTF-16 units
    if (value.type === 'ArrayExpression') {
        return true
    }
    if (value.type === 'NewExpression' && value.callee!.type === 'Identifier' && value.callee!.name === 'Array') {
        return true
    }
    return isCallOf(value, 'Object', ['keys', 'values', 'entries', 'getOwnPropertyNames']) || isCallOf(value, 'Array', ['from', 'of'])
}

function isDeclaredAsArray(context: RuleContext, identifier: Node): boolean {
    const variable = variableOf(context, identifier)
    if (!variable) {
        return false
    }
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        if (isArrayType(definition.name.typeAnnotation)) {
            return true
        }
        if (definition.type === 'Variable' && isArrayValue(definition.node.init)) {
            return true
        }
    }
    return false
}

const indexedLoops: Rule = {
    meta: { type: 'suggestion', docs: { description: '`for…of` not over an array: an indexed loop' } },
    create(context) {
        return {
            ForOfStatement(node) {
                const iterable = unwrap(node.right!)
                const isArray = isArrayValue(iterable) || (iterable.type === 'Identifier' && isDeclaredAsArray(context, iterable))
                if (isArray) {
                    context.report({
                        node,
                        message:
                            '`for…of` over an array creates an iterator on each loop: write an indexed `for` loop (`for (let i = 0, length = a.length; i < length; i++)`); `for…of` stays for a Map, a Set, an iterator and the code points of a string (CLAUDE.md, "Loops are indexed for loops").',
                    })
                }
            },
        }
    },
}

// Spread of a temporary object

function isTemporary(node: Node | null | undefined): boolean {
    if (!node) {
        return false
    }
    const value = unwrap(node)
    if (value.type === 'ObjectExpression' || value.type === 'ArrayExpression') {
        return true
    }
    if (value.type === 'ConditionalExpression') {
        return isTemporary(value.consequent) || isTemporary(value.alternate)
    }
    if (value.type === 'LogicalExpression') {
        return isTemporary(value.left) || isTemporary(value.right)
    }
    return false
}

const noTemporarySpread: Rule = {
    meta: { type: 'suggestion', docs: { description: 'No spread of an object or array created only to be spread' } },
    create(context) {
        return {
            SpreadElement(node) {
                if (isTemporary(node.argument)) {
                    context.report({
                        node,
                        message:
                            'A spread of an object or an array written in place (`...(c ? { x } : {})`) builds an object only to copy it: write the property, `undefined` where it has no value, as the `?: T | undefined` of the types allows (CLAUDE.md, "No intermediate objects").',
                    })
                }
            },
        }
    },
}

// A module does nothing when it is loaded

const ENVIRONMENT = ['process', 'globalThis', 'window', 'self', 'navigator', 'document', 'Bun', 'Deno']
const CONSTRUCTORS_OF_VALUES = ['Map', 'Set', 'Array', 'RegExp', 'Error', 'TypeError', 'RangeError', 'TextDecoder', 'TextEncoder']

interface ModuleCheck {
    readonly context: RuleContext
    // Functions that only build a value from their arguments, named in the options of the rule by the module that
    // declares them and their name (`src/x/y.ts#name`): a call to any other function, of this module too, may do
    // anything (its body isn't read), and so may one of the same name declared in another module
    readonly allowCalls: readonly string[]
}

function rootOf(node: Node): Node {
    let current = unwrap(node)
    while (current.type === 'MemberExpression' || current.type === 'CallExpression') {
        current = unwrap(current.type === 'MemberExpression' ? current.object! : current.callee!)
    }
    return current
}

function isOfThisModule(context: RuleContext, identifier: Node, kind: 'function' | 'class'): boolean {
    const variable = variableOf(context, identifier)
    if (!variable) {
        return false
    }
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        if (kind === 'function' && definition.type === 'FunctionName') {
            return true
        }
        if (kind === 'class' && definition.type === 'ClassName') {
            return true
        }
        if (definition.type === 'Variable' && definition.node.init) {
            const init = unwrap(definition.node.init)
            if (kind === 'function' ? isFunction(init) : init.type === 'ClassExpression') {
                return true
            }
        }
    }
    return false
}

// `this`, or a class of this module, or a member of one of them: what a class may write on itself when it is loaded
function isOwnClass(check: ModuleCheck, node: Node | null | undefined): boolean {
    if (!node) {
        return false
    }
    const root = rootOf(node)
    return root.type === 'ThisExpression' || (root.type === 'Identifier' && isOfThisModule(check.context, root, 'class'))
}

/** The path of a file, with `.` and `..` resolved and `/` as separator */
function normalizedPath(path: string): string {
    const parts = path.split('\\').join('/').split('/')
    const result: string[] = []
    for (let i = 0, length = parts.length; i < length; i++) {
        const part = parts[i]!
        if (part === '..') {
            result.pop()
        } else if (part !== '.' && !(part === '' && i > 0)) {
            result.push(part)
        }
    }
    return result.join('/')
}

/**
 * `<path of the module>#<name>` of the function a name refers to: declared in the file linted, or imported from a
 * relative path (`.js` read as `.ts`); undefined for anything else
 */
function declarationOf(context: RuleContext, identifier: Node): string | undefined {
    const variable = variableOf(context, identifier)
    if (!variable) {
        return undefined
    }
    const filename = normalizedPath(context.filename)
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        if (definition.type === 'FunctionName') {
            return filename + '#' + identifier.name
        }
        const declaration = definition.node.parent as (Node & { source?: Node }) | null | undefined
        if (definition.type === 'ImportBinding' && definition.node.type === 'ImportSpecifier' && declaration && declaration.source) {
            const specifier = String(declaration.source.value)
            if (!specifier.startsWith('.')) {
                return undefined
            }
            const imported = (definition.node as { imported?: Node }).imported
            const name = imported ? (imported.name ?? String(imported.value)) : identifier.name
            const folder = filename.slice(0, filename.lastIndexOf('/'))
            return normalizedPath(folder + '/' + specifier.replace(/\.js$/, '.ts')) + '#' + name
        }
    }
    return undefined
}

function isAllowedCall(check: ModuleCheck, callee: Node): boolean {
    const declaration = declarationOf(check.context, callee)
    if (declaration === undefined) {
        return false
    }
    for (let i = 0, length = check.allowCalls.length; i < length; i++) {
        if (declaration.endsWith('/' + check.allowCalls[i]!) || declaration === check.allowCalls[i]) {
            return true
        }
    }
    return false
}

function isCallAllowed(check: ModuleCheck, call: Node): boolean {
    const callee = unwrap(call.callee!)
    const args = call.arguments!
    if (callee.type === 'Identifier') {
        return (callee.name === 'Symbol' && !variableOf(check.context, callee)) || isAllowedCall(check, callee)
    }
    const method = memberName(callee)
    return (
        isCallOf(call, 'Array', ['from', 'of']) ||
        ((method === 'keys' || method === 'values' || method === 'entries') && args.length === 0 && !effectOf(check, callee.object)) ||
        (isCallOf(call, 'Object', ['create']) && args.length === 1 && unwrap(args[0]!).type === 'Literal' && unwrap(args[0]!).value === null) ||
        (isCallOf(call, 'Object', ['setPrototypeOf']) && args.length === 2 && unwrap(args[0]!).type === 'ObjectExpression')
    )
}

// The first expression that does something when the module is loaded, or undefined
function effectOf(check: ModuleCheck, node: Node | null | undefined): Node | undefined {
    if (!node) {
        return undefined
    }
    const value = unwrap(node)
    switch (value.type) {
        case 'Literal':
        case 'Identifier':
        case 'ArrowFunctionExpression':
        case 'FunctionExpression':
        case 'ThisExpression':
            return undefined
        case 'ClassExpression':
            return effectOfClass(check, value)
        case 'TemplateLiteral':
            return firstEffect(check, value.expressions!)
        case 'ArrayExpression':
            return firstEffect(check, value.elements!)
        case 'SpreadElement':
            return effectOf(check, value.argument)
        case 'ObjectExpression': {
            const properties = value.properties!
            for (let i = 0, length = properties.length; i < length; i++) {
                const property = properties[i]!
                const effect =
                    property.type === 'SpreadElement'
                        ? effectOf(check, property.argument)
                        : ((property.computed ? effectOf(check, property.key) : undefined) ?? effectOf(check, property.value as Node))
                if (effect) {
                    return effect
                }
            }
            return undefined
        }
        case 'UnaryExpression':
            return value.operator === 'delete' ? value : effectOf(check, value.argument)
        case 'BinaryExpression':
        case 'LogicalExpression':
            return effectOf(check, value.left) ?? effectOf(check, value.right)
        case 'ConditionalExpression':
            return effectOf(check, value.test) ?? effectOf(check, value.consequent) ?? effectOf(check, value.alternate)
        case 'MemberExpression': {
            const root = rootOf(value)
            if (root.type === 'Identifier' && ENVIRONMENT.includes(root.name!) && !variableOf(check.context, root)) {
                return value
            }
            return effectOf(check, value.object) ?? (value.computed ? effectOf(check, value.property) : undefined)
        }
        case 'CallExpression':
            return isCallAllowed(check, value) ? firstEffect(check, value.arguments!) : value
        case 'NewExpression': {
            const callee = unwrap(value.callee!)
            const allowed =
                callee.type === 'Identifier' &&
                ((CONSTRUCTORS_OF_VALUES.includes(callee.name!) && !variableOf(check.context, callee)) || isOfThisModule(check.context, callee, 'class'))
            return allowed ? firstEffect(check, value.arguments!) : value
        }
        default:
            return value
    }
}

function firstEffect(check: ModuleCheck, nodes: readonly (Node | null)[]): Node | undefined {
    for (let i = 0, length = nodes.length; i < length; i++) {
        const effect = effectOf(check, nodes[i])
        if (effect) {
            return effect
        }
    }
    return undefined
}

// A static block may only define what the class has: a property of the class, of its prototype or of a class of the
// same module, with values that do nothing
function effectOfStaticBlock(check: ModuleCheck, block: Node): Node | undefined {
    const statements = block.body as readonly Node[]
    for (let i = 0, length = statements.length; i < length; i++) {
        const statement = statements[i]!
        const expression = statement.type === 'ExpressionStatement' ? unwrap(statement.expression as Node) : undefined
        if (
            expression &&
            expression.type === 'AssignmentExpression' &&
            expression.operator === '=' &&
            unwrap(expression.left!).type === 'MemberExpression' &&
            isOwnClass(check, expression.left)
        ) {
            const effect = effectOf(check, expression.right)
            if (effect) {
                return effect
            }
            continue
        }
        if (expression && isCallOf(expression, 'Object', ['defineProperty']) && isOwnClass(check, expression.arguments![0])) {
            const effect = firstEffect(check, expression.arguments!.slice(1))
            if (effect) {
                return effect
            }
            continue
        }
        return statement
    }
    return undefined
}

function effectOfClass(check: ModuleCheck, node: Node): Node | undefined {
    // `class C extends mixin(Base)` runs the call when the module is loaded
    const effectOfSuperClass = effectOf(check, node.superClass)
    if (effectOfSuperClass) {
        return effectOfSuperClass
    }
    const members = (node.body as Node).body as readonly Node[]
    for (let i = 0, length = members.length; i < length; i++) {
        const member = members[i]!
        const effect =
            member.type === 'StaticBlock'
                ? effectOfStaticBlock(check, member)
                : ((member.computed ? effectOf(check, member.key) : undefined) ??
                  (member.static && (member.type === 'PropertyDefinition' || member.type === 'AccessorProperty')
                      ? effectOf(check, member.value as Node | null)
                      : undefined))
        if (effect) {
            return effect
        }
    }
    return undefined
}

function effectOfStatement(check: ModuleCheck, statement: Node): Node | undefined {
    switch (statement.type) {
        case 'ImportDeclaration':
        case 'ExportAllDeclaration':
        case 'FunctionDeclaration':
        case 'TSDeclareFunction':
        case 'TSTypeAliasDeclaration':
        case 'TSInterfaceDeclaration':
        case 'TSModuleDeclaration':
        case 'TSImportEqualsDeclaration':
        case 'EmptyStatement':
            return undefined
        case 'ExportNamedDeclaration':
            return statement.declaration ? effectOfStatement(check, statement.declaration) : undefined
        case 'ExportDefaultDeclaration':
            return statement.declaration!.type === 'FunctionDeclaration' || statement.declaration!.type === 'ClassDeclaration'
                ? effectOfStatement(check, statement.declaration!)
                : effectOf(check, statement.declaration)
        case 'ClassDeclaration':
            return effectOfClass(check, statement)
        case 'ExpressionStatement':
            // An expression that does nothing (`void function (…) {}`, which only makes the compiler check its types)
            return effectOf(check, statement.expression as Node) === undefined ? undefined : statement
        case 'VariableDeclaration': {
            if (statement.declare) {
                return undefined
            }
            const declarations = statement.declarations!
            for (let i = 0, length = declarations.length; i < length; i++) {
                const effect = effectOf(check, declarations[i]!.init)
                if (effect) {
                    return effect
                }
            }
            return undefined
        }
        default:
            return statement
    }
}

const moduleWithoutSideEffects: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'A module does nothing when it is loaded' },
        schema: [{ type: 'object', properties: { allowCalls: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    },
    create(context) {
        const check: ModuleCheck = { context, allowCalls: (context.options[0] as { allowCalls?: readonly string[] } | undefined)?.allowCalls ?? [] }
        return {
            Program(node) {
                const statements = node.body as readonly Node[]
                for (let i = 0, length = statements.length; i < length; i++) {
                    const effect = effectOfStatement(check, statements[i]!)
                    if (effect) {
                        context.report({
                            node: effect,
                            message:
                                'A module does nothing when it is loaded: `sideEffects` of package.json lets a bundler drop a module whose exports aren\'t used. At the top level only declare and create values of its own (constants, `Symbol(…)`, `new Map(…)`, classes and what they define on themselves, functions, calls to the functions of the `allowCalls` of this rule, named by their module and name (`src/x/y.ts#name`), which only build a value from their arguments: a call to another function, of this module too, is reported, since what it does is not read); patch, register, configure or read the environment in a function, at call time. The one exception is src/typeSystem/registerDataTypes.ts (CLAUDE.md, "A module does nothing when it is loaded").',
                        })
                    }
                }
            },
        }
    },
}

// Fields with an initializer

const noFieldInitializer: Rule = {
    meta: {
        type: 'suggestion',
        docs: { description: 'A field of a class has no initializer: a constant is a method of the prototype, state is set in the constructor' },
        schema: [
            { type: 'object', properties: { allowProtected: { type: 'boolean' }, allowBoundFunctions: { type: 'boolean' } }, additionalProperties: false },
        ],
    },
    create(context) {
        const options = context.options[0] as { allowProtected?: boolean; allowBoundFunctions?: boolean } | undefined
        const allowProtected = options?.allowProtected === true
        const allowBoundFunctions = options?.allowBoundFunctions === true
        const check = (node: Node): void => {
            if (
                node.value === null ||
                node.value === undefined ||
                node.static ||
                node.declare ||
                (allowBoundFunctions && unwrap(node.value as Node).type === 'ArrowFunctionExpression') ||
                (allowProtected && node.accessibility === 'protected')
            ) {
                return
            }
            context.report({
                node,
                message:
                    'A field with an initializer is created again in every instance, and a subclass can\'t override it with a method or a getter: a constant read from an instance is a method of the prototype (`_x(): T { return v }`), state a field set in the constructor, always in the same order (CLAUDE.md, "Constants, marks and state of a class").',
            })
        }
        return { PropertyDefinition: check, AccessorProperty: check }
    },
}

// # private members

const noHashPrivate: Rule = {
    meta: { type: 'problem', docs: { description: 'No `#` private members: `private` or `protected`' } },
    create(context) {
        const check = (node: Node): void => {
            if (node.key!.type === 'PrivateIdentifier') {
                context.report({
                    node,
                    message:
                        "A `#` member can't be written by a copy constructor that skips the constructor, nor read by the SQL builder, nor through a `Proxy`: mark it `private` (only the class reads it) or `protected` (a subclass does) (src/CONVENTIONS.md §3.2).",
                })
            }
        }
        return { PropertyDefinition: check, MethodDefinition: check, AccessorProperty: check }
    },
}

// Names that start with _

const noPrefixedNames: Rule = {
    meta: { type: 'problem', docs: { description: 'No declared name that starts with `_`' } },
    create(context) {
        const check = (name: Node | null | undefined): void => {
            if (name && name.type === 'Identifier' && name.name!.startsWith('_')) {
                context.report({
                    node: name,
                    message: `\`${name.name}\`: no prefix on a function, constant, type, class, field or method; who calls it is said by private and protected, and what is public by src/exports/. Name it for what it does, with the verb of its role (src/CONVENTIONS.md §3.1, §3.4). Only a parameter that isn't used starts with _ (§3.5).`,
                })
            }
        }
        const checkKey = (node: Node): void => {
            if (!node.computed) {
                check(node.key)
            }
        }
        return {
            FunctionDeclaration: (node) => check(node.id),
            ClassDeclaration: (node) => check(node.id),
            VariableDeclarator: (node) => check(node.id),
            TSTypeAliasDeclaration: (node) => check(node.id),
            TSInterfaceDeclaration: (node) => check(node.id),
            PropertyDefinition: checkKey,
            MethodDefinition: checkKey,
            AccessorProperty: checkKey,
            TSPropertySignature: checkKey,
            TSMethodSignature: checkKey,
        }
    },
}

// The name of an operation is typed

/** Whether a type written is `keyof X` of a type whose name starts with Sql (`keyof SqlOperation`, `keyof SqlBuilder`) */
function isKeyofOfSqlType(type: Node): boolean {
    const current = unwrapTypeParentheses(type)
    if (current.type !== 'TSTypeOperator' || current.operator !== 'keyof' || !current.typeAnnotation) {
        return false
    }
    const target = unwrapTypeParentheses(current.typeAnnotation)
    return target.type === 'TSTypeReference' && target.typeName?.type === 'Identifier' && target.typeName.name!.startsWith('Sql')
}

/** Whether a type written is string or OperationName, alone or in a union */
function isStringOrOperationName(type: Node): boolean {
    const current = unwrapTypeParentheses(type)
    if (current.type === 'TSUnionType') {
        const types = (current as { types?: readonly Node[] }).types ?? []
        for (let i = 0, length = types.length; i < length; i++) {
            if (isStringOrOperationName(types[i]!)) {
                return true
            }
        }
        return false
    }
    return (
        current.type === 'TSStringKeyword' ||
        (current.type === 'TSTypeReference' && current.typeName?.type === 'Identifier' && current.typeName.name === 'OperationName')
    )
}

const typedOperationNames: Rule = {
    meta: { type: 'problem', docs: { description: 'The name of an operation is typed, never cast' } },
    create(context) {
        const check = (node: Node): void => {
            const target = node.typeAnnotation
            if (!target) {
                return
            }
            const value = unwrap(node.expression as Node)
            const castsTheNameOfAnOperation =
                isKeyofOfSqlType(target) ||
                (isStringOrOperationName(target) && value.type === 'CallExpression' && memberName(unwrap(value.callee!)) === 'operationName')
            if (castsTheNameOfAnOperation) {
                context.report({
                    node,
                    message:
                        'The name of an operation is typed with keyof SqlOperation (or OperationName), never cast: with a cast a renamed operation leaves its old name behind without an error. Give the literal or the value that type (src/CONVENTIONS.md §3.4).',
                })
            }
        }
        return { TSAsExpression: check, TSTypeAssertion: check }
    },
}

// [impl] is written in a constructor

/** `impl` under one of the names it is imported with, or read from a namespace imported (`symbols.impl`) */
function isImplKey(names: readonly string[], namespaces: readonly string[], node: Node | undefined): boolean {
    if (!node) {
        return false
    }
    const key = unwrap(node)
    if (key.type === 'Identifier') {
        return names.includes(key.name!)
    }
    return memberName(key) === 'impl' && unwrap(key.object!).type === 'Identifier' && namespaces.includes(unwrap(key.object!).name!)
}

// In a constructor: of a class, or a function written as one (`function QueryOf(this: …, data) { this[impl] = data }`,
// named in PascalCase), which a facade of a class uses
function inConstructor(node: Node): boolean {
    let current = node.parent
    while (current) {
        if (current.type === 'FunctionExpression' || current.type === 'FunctionDeclaration' || current.type === 'ArrowFunctionExpression') {
            const parent = current.parent
            if (parent && parent.type === 'MethodDefinition') {
                return parent.kind === 'constructor'
            }
            return current.type !== 'ArrowFunctionExpression' && !!current.id && /^[A-Z]/.test(current.id.name!)
        }
        current = current.parent
    }
    return false
}

// Written on the object the constructor creates (`this`), in its constructor
function isWrittenByItsConstructor(object: Node | undefined, node: Node): boolean {
    return !!object && unwrap(object).type === 'ThisExpression' && inConstructor(node)
}

const implWrittenInConstructor: Rule = {
    meta: { type: 'problem', docs: { description: '`[impl]` is written only by the constructor of the object' } },
    create(context) {
        const message =
            "`[impl]` is written once, in the constructor of the root class, on the object it creates (`this`), and never changes: an object whose `[impl]` changes isn't the object the user holds anymore. Assign it in the constructor (`this[impl] = node`), or with `Object.defineProperty(this, impl, { value })` for the objects created once (src/CONVENTIONS.md §2.2)."
        // `impl`, and the names it is imported with (`import { impl as i }`)
        const names = ['impl']
        // The namespaces imported (`import * as symbols`), read as `symbols.impl`
        const namespaces: string[] = []
        return {
            ImportNamespaceSpecifier(node) {
                const local = (node as { local?: Node }).local
                if (local) {
                    namespaces.push(local.name!)
                }
            },
            ImportSpecifier(node) {
                const imported = (node as { imported?: Node }).imported
                const local = (node as { local?: Node }).local
                if (imported && local && (imported.name === 'impl' || imported.value === 'impl') && !names.includes(local.name!)) {
                    names.push(local.name!)
                }
            },
            AssignmentExpression(node) {
                const target = unwrap(node.left!)
                if (
                    target.type === 'MemberExpression' &&
                    target.computed &&
                    isImplKey(names, namespaces, target.property) &&
                    !isWrittenByItsConstructor(target.object, node)
                ) {
                    context.report({ node, message })
                }
            },
            CallExpression(node) {
                if (
                    (isCallOf(node, 'Object', ['defineProperty']) || isCallOf(node, 'Reflect', ['defineProperty'])) &&
                    isImplKey(names, namespaces, node.arguments![1]) &&
                    !isWrittenByItsConstructor(node.arguments![0], node)
                ) {
                    context.report({ node, message })
                }
            },
        }
    },
}

// Imports named with _

const noUnderscoreImport: Rule = {
    meta: { type: 'problem', docs: { description: 'No import whose name starts with `_`' } },
    create(context) {
        const check = (node: Node): void => {
            const local = (node as { local?: Node }).local
            if (local && local.name!.startsWith('_')) {
                context.report({
                    node,
                    message: `\`${local.name}\`: a name that starts with \`_\` hides an unused import from noUnusedLocals, and one in capitals from no-unused-vars, which reads it as a type parameter: import what the module uses, by its name, and remove the rest.`,
                })
            }
        }
        return { ImportSpecifier: check, ImportDefaultSpecifier: check, ImportNamespaceSpecifier: check }
    },
}

// void on anything but a name or a function written in place

const noVoidCall: Rule = {
    meta: { type: 'problem', docs: { description: '`void` only on a name or a function written in place: a promise is handled, not silenced' } },
    create(context) {
        return {
            UnaryExpression(node) {
                if (node.operator !== 'void') {
                    return
                }
                let argument = node.argument!
                while (argument.type === 'ParenthesizedExpression') {
                    argument = argument.expression as Node
                }
                // A name read for its documentation (`void query`), or a function written in place that only mentions types
                // for the compiler (`void function (_c: Connection) {}`): neither calls anything
                if (argument.type !== 'Identifier' && !isFunction(argument)) {
                    context.report({
                        node,
                        message:
                            '`void` stays only for a name read for its documentation (`void query`, a parameter of the signature) and a function written in place that only mentions types for the compiler (`void function (_c: Connection) {}`): on anything else it silences what the expression returns or calls, and if it is a promise, its rejection is left unhandled, which ends the process on Node.js and on Bun. Return or await the promise, or handle its rejection explicitly (`.then(undefined, ignoreX)`, with a function of the module whose comment says why the failure can be ignored), after checking what the driver really does: its types are not that check (CLAUDE.md, "Lint").',
                    })
                }
            },
        }
    },
}

// A promise of the global Promise in the library

const PROMISE_STATICS = ['resolve', 'reject', 'all', 'allSettled', 'race', 'any', 'withResolvers', 'try']

/** Whether the identifier is the global of that name, not a declaration of the module that hides it */
function isGlobal(context: RuleContext, identifier: Node, name: string): boolean {
    return identifier.type === 'Identifier' && identifier.name === name && variableOf(context, identifier) === undefined
}

/**
 * Whether the expression is the global of that name: the name (`Promise`), read from `globalThis`
 * (`globalThis.Promise`, `globalThis['Promise']`), or a `const` that holds one of them (`const P = Promise`)
 */
function isGlobalValue(context: RuleContext, node: Node, name: string, depth = 0): boolean {
    const current = unwrap(node)
    if (isGlobal(context, current, name)) {
        return true
    }
    if (current.type === 'MemberExpression') {
        return memberName(current) === name && isGlobal(context, unwrap(current.object!), 'globalThis')
    }
    if (current.type !== 'Identifier' || depth > 8) {
        return false
    }
    const definition = variableOf(context, current)?.defs[0]?.node
    return (
        definition?.type === 'VariableDeclarator' &&
        definition.parent?.type === 'VariableDeclaration' &&
        definition.parent.kind === 'const' &&
        definition.id?.type === 'Identifier' &&
        !!definition.init &&
        isGlobalValue(context, definition.init, name, depth + 1)
    )
}

const noGlobalPromise: Rule = {
    meta: { type: 'problem', docs: { description: 'No promise of the global Promise in the library' } },
    create(context) {
        const report = (node: Node): void => {
            context.report({
                node,
                message:
                    'A promise of the global Promise: the same code runs with the promises of the query runner (`SynchronousPromise` in the -sync runners), and a global promise in its chain breaks `sync()` without the compiler seeing it. Create it with the query runner (`createResolvedPromise`, `createRejectedPromise`, `executeCombined`…) or chain on the promise you have. Only a runner of a driver that is asynchronous may use it, as an exception of .oxlintrc.json with its reason (CLAUDE.md, "The code of src/ has no async nor await").',
            })
        }
        return {
            NewExpression(node) {
                if (isGlobalValue(context, node.callee!, 'Promise')) {
                    report(node)
                }
            },
            MemberExpression(node) {
                const name = memberName(node)
                if (name !== undefined && PROMISE_STATICS.includes(name) && isGlobalValue(context, node.object!, 'Promise')) {
                    report(node)
                }
            },
            VariableDeclarator(node) {
                // `const { resolve } = Promise`: a static taken out of the global Promise
                if (node.id?.type === 'ObjectPattern' && !!node.init && isGlobalValue(context, node.init, 'Promise')) {
                    report(node)
                }
            },
        }
    },
}

// The errors of the library

const NATIVE_ERRORS = ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError']

const libraryErrorsOnly: Rule = {
    meta: { type: 'problem', docs: { description: 'The library creates its own errors, a TsSqlError, never an Error of the platform' } },
    create(context) {
        const nativeErrorOf = (node: Node): string | undefined => {
            for (let i = 0, length = NATIVE_ERRORS.length; i < length; i++) {
                if (isGlobalValue(context, node, NATIVE_ERRORS[i]!)) {
                    return NATIVE_ERRORS[i]
                }
            }
            return undefined
        }
        const report = (node: Node, name: string): void => {
            context.report({
                node,
                message: `\`${name}\`: an error of the library is a \`TsSqlError\` with its reason (\`TsSqlProcessingError\`, …), which the documentation promises and the user recognises with \`instanceof\` and its reason (src/CONVENTIONS.md §5). A function the library registers in SQLite throws for SQLite, and its module is an exception of .oxlintrc.json.`,
            })
        }
        const check = (node: Node): void => {
            const name = nativeErrorOf(node.callee!)
            if (name !== undefined) {
                report(node, name)
                return
            }
            // Reflect.construct(Error, [message])
            const first = node.arguments?.[0]
            if (
                node.type === 'CallExpression' &&
                first &&
                memberName(unwrap(node.callee!)) === 'construct' &&
                isGlobalValue(context, unwrap(node.callee!).object!, 'Reflect')
            ) {
                const constructed = nativeErrorOf(first)
                if (constructed !== undefined) {
                    report(node, constructed)
                }
            }
        }
        return { NewExpression: check, CallExpression: check }
    },
}

// The marks of the types

function isUniqueSymbolType(node: Node | null | undefined): boolean {
    const type = node?.typeAnnotation?.typeAnnotation
    return !!type && type.type === 'TSTypeOperator' && (type as { operator?: string }).operator === 'unique' && type.typeAnnotation?.type === 'TSSymbolKeyword'
}

const MARKS_MODULE = 'src/vocabulary/marks.ts'

const marksInVocabulary: Rule = {
    meta: { type: 'problem', docs: { description: 'A mark only for TypeScript is declared in vocabulary/marks.ts and imported with import type' } },
    create(context) {
        const inMarks = normalizedPath(context.filename).endsWith(MARKS_MODULE)
        return {
            VariableDeclaration(node) {
                if (inMarks || !node.declare) {
                    return
                }
                const declarations = node.declarations!
                for (let i = 0, length = declarations.length; i < length; i++) {
                    if (isUniqueSymbolType(declarations[i]!.id)) {
                        context.report({
                            node: declarations[i]!,
                            message:
                                "A mark that exists only for TypeScript (`declare const x: unique symbol`) goes in src/vocabulary/marks.ts, a module of types only imported with `import type`: there the file says it doesn't exist at run time, and a value import of it fails on load instead of reading undefined (src/CONVENTIONS.md §4.1).",
                        })
                    }
                }
            },
            PropertyDefinition(node) {
                // `declare static readonly mark: unique symbol`: the same mark, declared in a class
                if (!inMarks && node.declare && isUniqueSymbolType(node)) {
                    context.report({
                        node,
                        message:
                            "A mark that exists only for TypeScript (`declare static readonly x: unique symbol`) goes in src/vocabulary/marks.ts as `declare const x: unique symbol`, a module of types only imported with `import type`: there the file says it doesn't exist at run time (src/CONVENTIONS.md §4.1).",
                    })
                }
            },
            ImportDeclaration(node) {
                const source = (node as { source?: Node }).source?.value
                const from = typeof source === 'string' ? source : ''
                if (!from.endsWith('/vocabulary/marks.js') || (node as { importKind?: string }).importKind === 'type') {
                    return
                }
                const specifiers = (node as { specifiers?: readonly Node[] }).specifiers ?? []
                for (let i = 0, length = specifiers.length; i < length; i++) {
                    if ((specifiers[i] as { importKind?: string }).importKind !== 'type') {
                        context.report({
                            node: specifiers[i]!,
                            message:
                                "src/vocabulary/marks.ts has only types: import its marks with `import type`, so the import says they don't exist at run time (src/CONVENTIONS.md §4.1).",
                        })
                    }
                }
            },
        }
    },
}

// One spelling for each question

const PLAIN_OBJECTS_MODULE = 'src/objects/plainObjects.ts'

function sourceTextOf(node: Node): string | undefined {
    const current = unwrap(node)
    if (current.type === 'Identifier') {
        return current.name
    }
    if (current.type === 'ThisExpression') {
        return 'this'
    }
    if (current.type === 'MemberExpression' && !current.computed) {
        const object = sourceTextOf(current.object!)
        return object === undefined ? undefined : object + '.' + current.property!.name
    }
    return undefined
}

/** The value of `typeof x === 'object'` (or `'object' === typeof x`) */
function typeofObjectOperand(node: Node): string | undefined {
    const current = unwrap(node)
    if (current.type !== 'BinaryExpression' || (current.operator !== '===' && current.operator !== '==')) {
        return undefined
    }
    const left = unwrap(current.left!)
    const right = unwrap(current.right!)
    const typeofSide = left.type === 'UnaryExpression' ? left : right
    const literalSide = typeofSide === left ? right : left
    if (typeofSide.type !== 'UnaryExpression' || typeofSide.operator !== 'typeof' || literalSide.type !== 'Literal' || literalSide.value !== 'object') {
        return undefined
    }
    return sourceTextOf(typeofSide.argument!)
}

/** The value of `x !== null` (or `null !== x`) */
function notNullOperand(node: Node): string | undefined {
    const current = unwrap(node)
    if (current.type !== 'BinaryExpression' || (current.operator !== '!==' && current.operator !== '!=')) {
        return undefined
    }
    const left = unwrap(current.left!)
    const right = unwrap(current.right!)
    if (right.type === 'Literal' && right.value === null && right.raw === 'null') {
        return sourceTextOf(left)
    }
    if (left.type === 'Literal' && left.value === null && left.raw === 'null') {
        return sourceTextOf(right)
    }
    return undefined
}

/** The value of `x` or `!!x` used as an operand of `&&`: true, it isn't null */
function truthyOperand(node: Node): string | undefined {
    let current = unwrap(node)
    if (current.type === 'UnaryExpression' && current.operator === '!') {
        const inner = unwrap(current.argument!)
        if (inner.type !== 'UnaryExpression' || inner.operator !== '!') {
            return undefined
        }
        current = unwrap(inner.argument!)
    }
    return current.type === 'Identifier' || current.type === 'ThisExpression' || current.type === 'MemberExpression' ? sourceTextOf(current) : undefined
}

/** Whether the node is an operand of a `&&` (through parentheses) */
function isAndOperand(node: Node): boolean {
    let parent = node.parent
    while (parent && parent.type === 'ParenthesizedExpression') {
        parent = parent.parent
    }
    return !!parent && parent.type === 'LogicalExpression' && parent.operator === '&&'
}

/** The operands of a chain of `&&`, through parentheses */
function andOperandsOf(node: Node, operands: Node[]): void {
    const current = unwrapParentheses(node)
    if (current.type === 'LogicalExpression' && current.operator === '&&') {
        andOperandsOf(current.left!, operands)
        andOperandsOf(current.right!, operands)
        return
    }
    operands.push(current)
}

function isObjectPrototype(node: Node): boolean {
    const current = unwrap(node)
    return memberName(current) === 'prototype' && unwrap(current.object!).type === 'Identifier' && unwrap(current.object!).name === 'Object'
}

/** The class of a data type, by its name: `IntType`, `ScaledBigIntsType` */
const DATA_TYPE_CLASS = /^[A-Z][A-Za-z0-9]*Type$/

/** The name of the class of a data type an expression names: `IntType`, `types.IntType`, `types['IntType']` */
function dataTypeClassName(node: Node): string | undefined {
    const current = unwrap(node)
    const name = current.type === 'Identifier' ? current.name : memberName(current)
    return name !== undefined && DATA_TYPE_CLASS.test(name) ? name : undefined
}

const oneSpelling: Rule = {
    meta: { type: 'problem', docs: { description: 'One spelling for each question of src/CONVENTIONS.md §5' }, schema: listSchema('allow') },
    create(context) {
        if (normalizedPath(context.filename).endsWith(PLAIN_OBJECTS_MODULE)) {
            return {}
        }
        const allowed = listedSites(
            context,
            (context.options[0] as { allow?: readonly Bridge[] } | undefined)?.allow ?? [],
            'comparison with a class of a data type',
            'allow',
        )
        const reportDataTypeClass = (node: Node, written: string): void => {
            if (allowed.listed(node)) {
                return
            }
            context.report({
                node,
                message: `${written}: the data type of a value source is asked with the family bits of its class, \`isIntClass(classOf(vs))\` (src/typeSystem/familyQuestions.ts), which answer for a data type of the user and an adapted subclass; if the question is missing, add its bit. A class of a data type is compared only where the bits are computed and in the public \`static is\`; where the question is the class itself and not its family, the comparison goes in the \`allow\` of this rule in .oxlintrc.json, by its file and function, with its reason (src/CONVENTIONS.md §5).`,
            })
        }
        return {
            LogicalExpression(node) {
                // The whole chain of `&&` once, from its top: `a && typeof x === 'object' && b && x !== null`
                if (node.operator !== '&&' || isAndOperand(node)) {
                    return
                }
                const operands: Node[] = []
                andOperandsOf(node, operands)
                let found = false
                for (let i = 0, length = operands.length; i < length && !found; i++) {
                    const value = typeofObjectOperand(operands[i]!)
                    if (value === undefined) {
                        continue
                    }
                    for (let j = 0; j < length; j++) {
                        if (j !== i && (notNullOperand(operands[j]!) === value || truthyOperand(operands[j]!) === value)) {
                            found = true
                            break
                        }
                    }
                }
                if (found) {
                    context.report({
                        node,
                        message:
                            "`typeof x === 'object' && x !== null` (or `x && typeof x === 'object'`): an object that can have properties is asked with the one helper, `isObjectLike` (src/objects/plainObjects.ts), which also counts a function as JavaScript does (src/CONVENTIONS.md §5, one spelling per question).",
                    })
                }
            },
            BinaryExpression(node) {
                if (
                    (node.operator === '===' || node.operator === '!==' || node.operator === '==' || node.operator === '!=') &&
                    (isObjectPrototype(node.left!) || isObjectPrototype(node.right!))
                ) {
                    context.report({
                        node,
                        message:
                            'A comparison with `Object.prototype`: a plain object is asked with the one helper, `isPlainObject` (src/objects/plainObjects.ts), which also accepts `Object.create(null)` (src/CONVENTIONS.md §5, one spelling per question).',
                    })
                    return
                }
                if (node.operator === 'instanceof') {
                    const name = dataTypeClassName(node.right!)
                    if (name !== undefined) {
                        reportDataTypeClass(node, '`instanceof ' + name + '`')
                    }
                    return
                }
                if (node.operator === '===' || node.operator === '!==' || node.operator === '==' || node.operator === '!=') {
                    // x.constructor === IntType, Object.getPrototypeOf(x) === IntType.prototype
                    const sides = [node.left!, node.right!]
                    for (let i = 0; i < 2; i++) {
                        const side = unwrap(sides[i]!)
                        const other = unwrap(sides[1 - i]!)
                        const isConstructor = memberName(side) === 'constructor'
                        const isPrototypeOf = isCallOf(side, 'Object', ['getPrototypeOf']) || isCallOf(side, 'Reflect', ['getPrototypeOf'])
                        const name = isConstructor
                            ? dataTypeClassName(other)
                            : isPrototypeOf && memberName(other) === 'prototype'
                              ? dataTypeClassName(other.object!)
                              : undefined
                        if (name !== undefined) {
                            reportDataTypeClass(
                                node,
                                isConstructor ? '`x.constructor === ' + name + '`' : '`Object.getPrototypeOf(x) === ' + name + '.prototype`',
                            )
                            return
                        }
                    }
                    // The class itself: x === IntType
                    for (let i = 0; i < 2; i++) {
                        const name = dataTypeClassName(sides[i]!)
                        if (name !== undefined) {
                            reportDataTypeClass(node, '`x === ' + name + '`')
                            return
                        }
                    }
                }
            },
            SwitchCase(node) {
                // switch (x) { case IntType: … }: a comparison by identity with the class
                const name = node.test ? dataTypeClassName(node.test) : undefined
                if (name !== undefined) {
                    reportDataTypeClass(node, '`case ' + name + '`')
                }
            },
            CallExpression(node) {
                const callee = unwrap(node.callee!)
                const method = memberName(callee)
                const args = node.arguments ?? []
                // Object.is(x, IntType): the comparison by identity under another name
                if (isCallOf(node, 'Object', ['is'])) {
                    for (let i = 0, length = args.length; i < length; i++) {
                        const name = dataTypeClassName(args[i]!)
                        if (name !== undefined) {
                            reportDataTypeClass(node, '`Object.is(x, ' + name + ')`')
                            return
                        }
                    }
                }
                // [IntType, DoubleType].includes(x), new Set([IntType]).has(x): the comparison with each class of a list
                if ((method === 'includes' || method === 'indexOf' || method === 'has') && callee.object) {
                    let list = unwrap(callee.object)
                    if (list.type === 'NewExpression' && list.callee?.type === 'Identifier' && list.callee.name === 'Set' && list.arguments?.[0]) {
                        list = unwrap(list.arguments[0])
                    }
                    const elements = list.type === 'ArrayExpression' ? ((list as { elements?: readonly (Node | null)[] }).elements ?? []) : []
                    for (let i = 0, length = elements.length; i < length; i++) {
                        const element = elements[i]
                        const name = element ? dataTypeClassName(element) : undefined
                        if (name !== undefined) {
                            reportDataTypeClass(node, '`[' + name + ', …].' + method + '(x)`')
                            return
                        }
                    }
                }
                // IntType.prototype.isPrototypeOf(x), and through call or apply, whose first argument is the prototype
                // asked: IntType.prototype.isPrototypeOf.call(IntType.prototype, x), Object.prototype.isPrototypeOf.call(…)
                let prototype: Node | undefined
                if (method === 'isPrototypeOf') {
                    prototype = unwrap(callee.object!)
                } else if ((method === 'call' || method === 'apply') && memberName(unwrap(callee.object!)) === 'isPrototypeOf' && node.arguments?.[0]) {
                    prototype = unwrap(node.arguments[0])
                }
                const name = prototype && memberName(prototype) === 'prototype' ? dataTypeClassName(prototype.object!) : undefined
                if (name !== undefined) {
                    reportDataTypeClass(node, '`' + name + '.prototype.isPrototypeOf(x)`')
                }
            },
            'Program:exit': (program) => allowed.reportUnused(program),
        }
    },
}

// Object.create of an object

const noObjectCreate: Rule = {
    meta: { type: 'problem', docs: { description: '`Object.create` only of null' } },
    create(context) {
        return {
            CallExpression(node) {
                if (!isCallOf(node, 'Object', ['create'])) {
                    return
                }
                const first = node.arguments![0]
                if (first && unwrap(first).type === 'Literal' && (unwrap(first) as { raw?: string }).raw === 'null') {
                    if (enclosingFunctionName(node) === 'emptyDictionary') {
                        return
                    }
                    context.report({
                        node,
                        message:
                            '`Object.create(null)` written as it is: a dictionary without a prototype is `emptyDictionary()` (src/objects/plainObjects.ts), which gives it its type without a cast (src/CONVENTIONS.md §2.7).',
                    })
                    return
                }
                context.report({
                    node,
                    message:
                        '`Object.create` of an object: the new one inherits what the other has, its `[impl]` too, and reads it through the prototype. A part that refers to another is created as a part of its own (`new …Node(other)`), and a dictionary is `emptyDictionary()` (src/objects/plainObjects.ts), an `Object.create(null)` with its type (src/CONVENTIONS.md §1.8, §2.7).',
                })
            },
        }
    },
}

// A cast only inside a named bridge of the allow list: every `as` and `<T>` but `as const` and `as unknown` (which
// gives up the type, the cast is the `as` after it), and the implementation of overloads that gives back a parameter
// as it is (a cast without `as`)

interface Bridge {
    readonly file: string
    readonly function: string
    /** The casts its function has, 1 when absent: one more is reported, and one fewer asks to lower it */
    readonly count?: number
    readonly reason: string
}

/**
 * The name of the declaration a node is in: a function (`name`), a member of a class (`Class.method`, also a field), a
 * member of an interface (`Interface.member`), a type (`Alias`), or `<module>`
 */
function enclosingFunctionName(node: Node): string {
    for (let current = node.parent; current; current = current.parent) {
        if ((current.type === 'FunctionDeclaration' || current.type === 'TSDeclareFunction') && current.id?.name) {
            return current.id.name
        }
        if (current.type === 'MethodDefinition' || current.type === 'PropertyDefinition' || current.type === 'TSAbstractMethodDefinition') {
            const classNode = current.parent?.parent
            const className = classNode?.id?.name ?? (classNode?.parent?.type === 'VariableDeclarator' ? classNode.parent.id?.name : undefined)
            return (className ?? '<class>') + '.' + (current.key?.name ?? '<computed>')
        }
        if ((current.type === 'FunctionExpression' || current.type === 'ArrowFunctionExpression') && current.parent?.type === 'VariableDeclarator') {
            return current.parent.id?.name ?? '<function>'
        }
        if (current.type === 'TSMethodSignature' || current.type === 'TSPropertySignature') {
            const owner = current.parent?.parent
            if (owner?.type === 'TSInterfaceDeclaration' && owner.id?.name) {
                return owner.id.name + '.' + (current.key?.name ?? '<computed>')
            }
        }
        if ((current.type === 'TSTypeAliasDeclaration' || current.type === 'TSInterfaceDeclaration') && current.id?.name) {
            return current.id.name
        }
    }
    return '<module>'
}

/** The expression inside its parentheses */
function unwrapParentheses(node: Node): Node {
    let current = node
    while (current.type === 'ParenthesizedExpression') {
        current = current.expression as Node
    }
    return current
}

/** The type inside its parentheses */
function unwrapTypeParentheses(type: Node): Node {
    let current = type
    while (current.type === 'TSParenthesizedType' && current.typeAnnotation) {
        current = current.typeAnnotation
    }
    return current
}

const CONTAINERS = new Set(['Array', 'ReadonlyArray', 'Record', 'Map', 'ReadonlyMap', 'Set', 'ReadonlySet', 'WeakMap', 'Promise', 'PromiseLike'])

/**
 * Whether a type written is any or a container of any: `any`, `any[]`, `readonly any[]`, `Array<any>`,
 * `Record<string, any>`, `Map<K, any>`, `Set<any>`, `Promise<any>`, a union with one of them (`any | undefined`), or an
 * alias of the module that is one of them (`type Anything = any`). A type of the library with any as a wildcard
 * argument (`ValueSource<any, …>`) is not: it keeps checking what isn't the wildcard
 */
function isAnyOrContainerOfAny(written: Node, anyAliases: ReadonlySet<string>): boolean {
    const type = unwrapTypeParentheses(written)
    if (isAny(type, anyAliases)) {
        return true
    }
    if (type.type === 'TSUnionType') {
        const types = (type as { types?: readonly Node[] }).types ?? []
        for (let i = 0, length = types.length; i < length; i++) {
            if (isAnyOrContainerOfAny(types[i]!, anyAliases)) {
                return true
            }
        }
        return false
    }
    if (type.type === 'TSTypeOperator' && type.typeAnnotation) {
        return isAnyOrContainerOfAny(type.typeAnnotation, anyAliases)
    }
    if (type.type === 'TSArrayType') {
        return isAny(unwrapTypeParentheses(type.elementType!), anyAliases)
    }
    if (type.type === 'TSTypeReference' && type.typeName?.type === 'Identifier' && CONTAINERS.has(type.typeName.name!)) {
        const params = type.typeArguments?.params ?? []
        for (let i = 0, length = params.length; i < length; i++) {
            if (isAny(unwrapTypeParentheses(params[i]!), anyAliases)) {
                return true
            }
        }
    }
    return false
}

/** Whether a type written is `any` or the name of an alias of the module that is a type with any */
function isAny(type: Node, anyAliases: ReadonlySet<string>): boolean {
    return (
        type.type === 'TSAnyKeyword' ||
        (type.type === 'TSTypeReference' && type.typeName?.type === 'Identifier' && !type.typeArguments && anyAliases.has(type.typeName.name!))
    )
}

/** The aliases of the module that are any or a container of any (`type Anything = any`), also through another alias */
function anyAliasesOf(program: Node): Set<string> {
    const aliases: Node[] = []
    const body = program.body as readonly Node[]
    for (let i = 0, length = body.length; i < length; i++) {
        let statement = body[i]!
        if ((statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') && statement.declaration) {
            statement = statement.declaration
        }
        if (statement.type === 'TSTypeAliasDeclaration' && statement.id?.name && !(statement as { typeParameters?: unknown }).typeParameters) {
            aliases.push(statement)
        }
    }
    const found = new Set<string>()
    // Until no alias is added: an alias of an alias of any
    for (let changed = true; changed;) {
        changed = false
        for (let i = 0, length = aliases.length; i < length; i++) {
            const alias = aliases[i]!
            if (!found.has(alias.id!.name!) && isAnyOrContainerOfAny(alias.typeAnnotation!, found)) {
                found.add(alias.id!.name!)
                changed = true
            }
        }
    }
    return found
}

/**
 * Whether the identifier is declared unknown: a variable with a value (`const u: unknown = x`) or a parameter
 * (`function f(u: unknown)`). A cast of it is a cast through unknown in two lines
 */
function isDeclaredUnknown(context: RuleContext, identifier: Node): boolean {
    const variable = variableOf(context, identifier)
    if (!variable) {
        return false
    }
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        const declarator = definition.node
        if (declarator.type === 'VariableDeclarator' && declarator.init && declarator.id?.typeAnnotation?.typeAnnotation?.type === 'TSUnknownKeyword') {
            return true
        }
        if (definition.type === 'Parameter' && definition.name.typeAnnotation?.typeAnnotation?.type === 'TSUnknownKeyword') {
            return true
        }
    }
    return false
}

/** The names of the type parameters declared around a node: of its functions, classes, interfaces and types */
function typeParametersAround(node: Node): Set<string> {
    const names = new Set<string>()
    for (let current = node.parent; current; current = current.parent) {
        const params = (current as { typeParameters?: { params?: readonly Node[] } | null }).typeParameters?.params ?? []
        for (let i = 0, length = params.length; i < length; i++) {
            const name = params[i]!.name as unknown as Node | string | undefined
            const text = typeof name === 'string' ? name : name?.name
            if (text) {
                names.add(text)
            }
        }
    }
    return names
}

/** A class of the library reached by a downcast: its name ends with Node, Impl or Part (not HasImpl, the shape of a holder) */
const LIBRARY_CLASS = /^(?!Has)[A-Z][A-Za-z0-9]*(Node|Impl|Part)$/

/** Whether every member of the type written is a class of the library (`ColumnNode`, `WithSelectImpl | ValuesImpl`) */
function isLibraryClass(written: Node): boolean {
    const type = unwrapTypeParentheses(written)
    if (type.type === 'TSUnionType') {
        const types = (type as { types?: readonly Node[] }).types ?? []
        for (let i = 0, length = types.length; i < length; i++) {
            if (!isLibraryClass(types[i]!)) {
                return false
            }
        }
        return types.length > 0
    }
    return type.type === 'TSTypeReference' && type.typeName?.type === 'Identifier' && LIBRARY_CLASS.test(type.typeName.name!)
}

/** Whether the type written is a dictionary: `Record<…>` or an object type with an index signature */
function isDictionary(written: Node): boolean {
    const type = unwrapTypeParentheses(written)
    if (type.type === 'TSTypeReference' && type.typeName?.type === 'Identifier' && type.typeName.name === 'Record') {
        return true
    }
    if (type.type === 'TSTypeLiteral') {
        const members = (type as { members?: readonly Node[] }).members ?? []
        for (let i = 0, length = members.length; i < length; i++) {
            if (members[i]!.type === 'TSIndexSignature') {
                return true
            }
        }
    }
    return false
}

/** What the cast is, for its message */
function castDescription(node: Node, anyAliases: ReadonlySet<string>, context: RuleContext): string {
    const target = node.typeAnnotation!
    const inner = unwrapParentheses(node.expression as Node)
    if (isAnyOrContainerOfAny(target, anyAliases)) {
        return '`as` a type with `any`, which turns the compiler off for the value'
    }
    if (
        ((inner.type === 'TSAsExpression' || inner.type === 'TSTypeAssertion') && inner.typeAnnotation?.type === 'TSUnknownKeyword') ||
        (inner.type === 'Identifier' && isDeclaredUnknown(context, inner))
    ) {
        return '`as unknown as` (or `as` of a variable or parameter declared unknown), which turns the compiler off for the value'
    }
    const type = unwrapTypeParentheses(target)
    if (type.type === 'TSTypeReference' && type.typeName?.type === 'Identifier' && !type.typeArguments && typeParametersAround(node).has(type.typeName.name!)) {
        return "`as` a type parameter: the caller chooses the type and nothing checks it; a type parameter that only types the result is a sign the function doesn't need it"
    }
    if (isLibraryClass(target)) {
        return '`as` a class of the library: ask with `instanceof` of the class, which narrows the type and checks the value (src/CONVENTIONS.md §5)'
    }
    if (isDictionary(target)) {
        return "`as` a dictionary: read a property of a value that isn't typed with `propertyOf` (src/objects/), or give the value the type it has"
    }
    return 'a cast'
}

/** The names of the parameters of a function */
function parameterNames(fn: Node): Set<string> {
    const names = new Set<string>()
    const params = (fn as { params?: readonly Node[] }).params ?? []
    for (let i = 0, length = params.length; i < length; i++) {
        let param = params[i]!
        if (param.type === 'TSParameterProperty') {
            param = (param as { parameter?: Node }).parameter ?? param
        }
        if (param.type === 'AssignmentPattern' && param.left) {
            param = param.left
        }
        if (param.type === 'Identifier' && param.name) {
            names.add(param.name)
        }
    }
    return names
}

/**
 * The implementations of overloads of a list of statements and of the classes among them: a function declared after a
 * signature of the same name (`function f(…): X` followed by `function f(…) { … }`), or a method after a method without
 * body of the same name (its function, the value of the method)
 */
function overloadImplementationsOf(statements: readonly Node[], found: Node[]): void {
    for (let i = 0, length = statements.length; i < length; i++) {
        let statement = statements[i]!
        if ((statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') && statement.declaration) {
            statement = statement.declaration
        }
        if (statement.type === 'FunctionDeclaration' && statement.id?.name && i > 0) {
            let previous = statements[i - 1]!
            if ((previous.type === 'ExportNamedDeclaration' || previous.type === 'ExportDefaultDeclaration') && previous.declaration) {
                previous = previous.declaration
            }
            if (previous.type === 'TSDeclareFunction' && previous.id?.name === statement.id.name) {
                found.push(statement)
            }
        } else if (statement.type === 'MethodDefinition' && i > 0) {
            const previous = statements[i - 1]!
            const value = statement.value as Node | undefined
            if (
                value?.body &&
                (previous.type === 'MethodDefinition' || previous.type === 'TSAbstractMethodDefinition') &&
                (previous.value as Node | undefined)?.type === 'TSEmptyBodyFunctionExpression' &&
                previous.key?.name !== undefined &&
                previous.key.name === statement.key?.name &&
                !!previous.static === !!statement.static
            ) {
                found.push(value)
            }
        } else if (statement.type === 'ClassDeclaration' || statement.type === 'ClassExpression') {
            const classBody = statement.body as Node | undefined
            overloadImplementationsOf((classBody?.body as readonly Node[] | undefined) ?? [], found)
        }
    }
}

/**
 * The parameters a returned expression gives back as they are: the parameter (`return v`), also in parentheses, as an
 * operand of `??`, `||` or `&&`, or a branch of a conditional (`return c ? v : x`)
 */
function parametersGivenBack(expression: Node, names: ReadonlySet<string>, found: Node[]): void {
    const current = unwrapParentheses(expression)
    if (current.type === 'Identifier' && names.has(current.name!)) {
        found.push(current)
    } else if (current.type === 'LogicalExpression') {
        parametersGivenBack(current.left!, names, found)
        parametersGivenBack(current.right!, names, found)
    } else if (current.type === 'ConditionalExpression') {
        parametersGivenBack(current.consequent!, names, found)
        parametersGivenBack(current.alternate!, names, found)
    }
}

/**
 * The parameters the implementations of overloads give back as they are, in every `return` of their body (also inside
 * a block, an `if` or a loop; not in a function written inside, whose return is its own): the overloads say what it
 * gives, and the body gives back what it received, a cast without `as`
 */
function returnsOfOverloadsAsCasts(implementations: readonly Node[], found: Node[]): void {
    for (let i = 0, length = implementations.length; i < length; i++) {
        const fn = implementations[i]!
        const names = parameterNames(fn)
        const visit = (current: unknown): void => {
            if (current === null || typeof current !== 'object') {
                return
            }
            if (Array.isArray(current)) {
                for (let j = 0, items = current.length; j < items; j++) {
                    visit(current[j])
                }
                return
            }
            const node = current as Node
            if (isFunction(node) || node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration' || node.type === 'ClassExpression') {
                return
            }
            if (node.type === 'ReturnStatement') {
                if (node.argument) {
                    parametersGivenBack(node.argument, names, found)
                }
                return
            }
            for (const key of Object.keys(node)) {
                if (key !== 'parent') {
                    visit((node as unknown as Record<string, unknown>)[key])
                }
            }
        }
        visit(fn.body)
    }
}

/** The schema of a list of entries by file and declaration, with its reason and the count of what it allows */
function listSchema(name: string): unknown {
    return [
        {
            type: 'object',
            properties: {
                [name]: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {
                            file: { type: 'string' },
                            function: { type: 'string' },
                            count: { type: 'integer', minimum: 2 },
                            reason: { type: 'string' },
                        },
                        required: ['file', 'function', 'reason'],
                        additionalProperties: false,
                    },
                },
            },
            additionalProperties: false,
        },
    ]
}

interface ListedSites {
    /** Whether the node is in a declaration of the list, counted; one more than its count is reported */
    listed(node: Node): boolean
    /** Reports the entries of the file that allow more than what is left */
    reportUnused(program: Node): void
}

/**
 * The entries of a list by file and declaration (`name`, `Class.method`, `Interface.member`, a type): what they allow is
 * counted, one more than the count of its entry is reported, and an entry with less than its count asks to lower it or
 * to be removed. The top level of a module is never an entry
 */
function listedSites(context: RuleContext, entries: readonly Bridge[], what: string, listName: string): ListedSites {
    const filename = normalizedPath(context.filename)
    const used = new Map<number, number>()
    return {
        listed(node) {
            const name = enclosingFunctionName(node)
            for (let i = 0, length = entries.length; i < length; i++) {
                if (name !== '<module>' && filename.endsWith(entries[i]!.file) && entries[i]!.function === name) {
                    const found = (used.get(i) ?? 0) + 1
                    used.set(i, found)
                    const count = entries[i]!.count ?? 1
                    if (found > count) {
                        context.report({
                            node,
                            message:
                                'One more ' +
                                what +
                                ' in `' +
                                name +
                                '` than the count of its entry in the `' +
                                listName +
                                '` of .oxlintrc.json (' +
                                String(count) +
                                '): give the value the type it has, or raise the count with the reason of the new one.',
                        })
                    }
                    return true
                }
            }
            return false
        },
        reportUnused(program) {
            for (let i = 0, length = entries.length; i < length; i++) {
                if (!filename.endsWith(entries[i]!.file)) {
                    continue
                }
                const found = used.get(i) ?? 0
                if (found === 0) {
                    context.report({
                        node: program,
                        message:
                            'The entry `' +
                            entries[i]!.function +
                            '` of this file in the `' +
                            listName +
                            '` of .oxlintrc.json has no ' +
                            what +
                            ' left: remove it.',
                    })
                } else if (found < (entries[i]!.count ?? 1)) {
                    context.report({
                        node: program,
                        message:
                            'The entry `' +
                            entries[i]!.function +
                            '` in the `' +
                            listName +
                            '` of .oxlintrc.json has ' +
                            String(found) +
                            ', fewer than its count: lower it.',
                    })
                }
            }
        },
    }
}

const castsOnlyInBridges: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'A cast only inside a named bridge of the allow list, each with its reason' },
        schema: listSchema('bridges'),
    },
    create(context) {
        const bridges = listedSites(context, (context.options[0] as { bridges?: readonly Bridge[] } | undefined)?.bridges ?? [], 'cast', 'bridges')
        let anyAliases: ReadonlySet<string> = new Set()
        let neverAliases: ReadonlySet<string> = new Set()
        const reportOutside = (node: Node, what: string): void => {
            context.report({
                node,
                message:
                    what +
                    ', in `' +
                    enclosingFunctionName(node) +
                    '`, which is not a bridge: give the value the type it has, or call a named bridge (nodeOf, asNodeValueSource, asPublicValueSource, startedIn, tableOrViewOfLeftJoin…); a cast that stays goes in a function listed in the `bridges` of this rule in .oxlintrc.json, by its file and its name, with its reason (CLAUDE.md, "Lint").',
            })
        }
        const check = (node: Node): void => {
            const target = node.typeAnnotation
            if (!target) {
                return
            }
            // `as const` keeps the type of the literal, and `as unknown` gives up the type: neither says more than the
            // value has (the `as` after an `as unknown` is the cast)
            if (
                target.type === 'TSUnknownKeyword' ||
                (target.type === 'TSTypeReference' && target.typeName?.type === 'Identifier' && target.typeName.name === 'const')
            ) {
                return
            }
            // `as never` (also through an alias of never) passes any check, as `as any` does: never empty-handed, it is no bridge
            if (isNeverType(target, neverAliases)) {
                context.report({
                    node,
                    message:
                        '`as never`, in `' +
                        enclosingFunctionName(node) +
                        "`: never is assignable to every type, so the value passes wherever it goes, the cast of `as any` under another name. never is the empty type: a function that doesn't return, a branch that can't happen, the parameter of the top type of a function in a constraint or a conditional; give the value the type it has, or cross in a named bridge with `as unknown as <the type it has>` and its reason (src/CONVENTIONS.md §6).",
                })
                return
            }
            if (!bridges.listed(node)) {
                reportOutside(node, castDescription(node, anyAliases, context))
            }
        }
        return {
            Program(program) {
                anyAliases = anyAliasesOf(program)
                neverAliases = neverAliasesOf(program)
                const implementations: Node[] = []
                overloadImplementationsOf(program.body as readonly Node[], implementations)
                const returns: Node[] = []
                returnsOfOverloadsAsCasts(implementations, returns)
                for (let i = 0, length = returns.length; i < length; i++) {
                    if (!bridges.listed(returns[i]!)) {
                        reportOutside(
                            returns[i]!,
                            'The implementation of overloads gives back a parameter as it is: the overloads say what it is, a cast without `as`',
                        )
                    }
                }
            },
            TSAsExpression: check,
            TSTypeAssertion: check,
            'Program:exit': (program) => bridges.reportUnused(program),
        }
    },
}

// any only as a wildcard: an argument of a type, or the branch of a conditional that detects any

/** The references whose argument any is a value of any type, not a wildcard of a type of the library */
const VALUE_CONTAINERS = new Set([
    'Array',
    'ReadonlyArray',
    'Record',
    'Map',
    'ReadonlyMap',
    'Set',
    'ReadonlySet',
    'WeakMap',
    'WeakSet',
    'Promise',
    'PromiseLike',
    'Iterable',
    'AsyncIterable',
    // The types of TypeScript that give back the type they receive, or its members: with any they are any
    'Readonly',
    'Partial',
    'Required',
    'NonNullable',
    'Awaited',
    'NoInfer',
    'Exclude',
    'Extract',
])

/**
 * The aliases of a module that give back one of their type parameters as it is (`type Id<T> = T`), also through
 * parentheses: with any as that argument they are any. One imported from another module is seen by
 * test/runners/general/AnyWildcards.test.ts, with the checker
 */
function identityAliasesOf(program: Node): Map<string, number> {
    const found = new Map<string, number>()
    const body = program.body as readonly Node[]
    for (let i = 0, length = body.length; i < length; i++) {
        let statement = body[i]!
        if ((statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') && statement.declaration) {
            statement = statement.declaration
        }
        const params = (statement as { typeParameters?: { params?: readonly Node[] } | null }).typeParameters?.params
        if (statement.type !== 'TSTypeAliasDeclaration' || !statement.id?.name || !params) {
            continue
        }
        const type = unwrapTypeParentheses(statement.typeAnnotation!)
        if (type.type !== 'TSTypeReference' || type.typeName?.type !== 'Identifier' || type.typeArguments) {
            continue
        }
        for (let j = 0, paramsLength = params.length; j < paramsLength; j++) {
            const name = params[j]!.name as unknown as Node | string | undefined
            if ((typeof name === 'string' ? name : name?.name) === type.typeName.name) {
                found.set(statement.id.name, j)
            }
        }
    }
    return found
}

/** Whether a type parameter list belongs to code that types values with it: a function with a body or a class */
function typesValues(typeParameters: Node | null | undefined): boolean {
    const owner = typeParameters?.parent
    return (
        !!owner &&
        (owner.type === 'FunctionDeclaration' ||
            owner.type === 'FunctionExpression' ||
            owner.type === 'ArrowFunctionExpression' ||
            owner.type === 'ClassDeclaration' ||
            owner.type === 'ClassExpression')
    )
}

/** Whether the conditional asks whether a type is any: `IsAny<X> extends true`, `0 extends 1 & X`, `'any' extends X` */
function detectsAny(conditional: Node): boolean {
    const check = unwrapTypeParentheses((conditional as { checkType?: Node }).checkType!)
    const extendsType = unwrapTypeParentheses((conditional as { extendsType?: Node }).extendsType!)
    if (check.type === 'TSTypeReference' && check.typeName?.type === 'Identifier' && check.typeName.name === 'IsAny') {
        return extendsType.type === 'TSLiteralType' && (extendsType as { literal?: Node }).literal?.value === true
    }
    const literal = check.type === 'TSLiteralType' ? (check as { literal?: Node }).literal : undefined
    if (literal?.value === 0 && extendsType.type === 'TSIntersectionType') {
        const types = (extendsType as { types?: readonly Node[] }).types ?? []
        for (let i = 0, length = types.length; i < length; i++) {
            const member = unwrapTypeParentheses(types[i]!)
            if (member.type === 'TSLiteralType' && (member as { literal?: Node }).literal?.value === 1) {
                return true
            }
        }
        return false
    }
    return literal?.value === 'any'
}

/** Whether a reference to a type gives a value of the type of its argument at that position: a container, an identity */
function givesItsArgument(name: Node | boolean | null | undefined, argument: Node, identityAliases: ReadonlyMap<string, number>): boolean {
    if (typeof name !== 'object' || name?.type !== 'Identifier') {
        return false
    }
    if (VALUE_CONTAINERS.has(name.name!)) {
        return true
    }
    const position = identityAliases.get(name.name!)
    const args = (argument.parent as { params?: readonly Node[] } | undefined)?.params ?? []
    return position !== undefined && args[position] === argument
}

/**
 * Why an any of a type is accepted as a wildcard: the argument of a reference to a type (`ValueSource<any, …>`: any
 * instantiation, also in an `extends` or an `implements`), not of a container of values (`any[]`, `Array<any>`,
 * `Promise<any>`, `Record<K, any>`, `class C extends Map<string, any>`) nor of a type that gives it back (`Readonly<any>`,
 * `NonNullable<any>`, `type Id<T> = T` of the module), nor of a call; the branch of a conditional that detects any
 * (`0 extends 1 & T ? any : …`), which gives back the any it received; a hole of a template literal type
 * (`${DB}${any}`), a text; or a pattern, inside the type a conditional compares with or the constraint of a type
 * parameter of a type (an alias, an interface, a signature without body): the constraint of the type parameter of a
 * function or a class types its values (`<R extends { data: any }>(r: R)`: `r.data` is any), so there any is accepted
 * only as the argument of a type
 */
function isWildcard(node: Node, identityAliases: ReadonlyMap<string, number>): boolean {
    const parent = node.parent
    if (!parent) {
        return false
    }
    if (parent.type === 'TSTypeParameterInstantiation') {
        const owner = parent.parent
        if (!owner) {
            return false
        }
        if (owner.type === 'TSTypeReference') {
            return !givesItsArgument(owner.typeName, node, identityAliases)
        }
        if (owner.type === 'TSClassImplements' || owner.type === 'TSInterfaceHeritage') {
            return !givesItsArgument(owner.expression, node, identityAliases)
        }
        if (owner.type === 'ClassDeclaration' || owner.type === 'ClassExpression') {
            return !givesItsArgument(owner.superClass, node, identityAliases)
        }
        return owner.type === 'TSTypeQuery' || owner.type === 'TSImportType'
    }
    if (parent.type === 'TSConditionalType' && (parent as { trueType?: Node }).trueType === node && detectsAny(parent)) {
        return true
    }
    // A hole of a template literal type (`${DB}${any}`): a text, never a value of type any
    if (parent.type === 'TSTemplateLiteralType') {
        return true
    }
    // A pattern: inside what a conditional compares with (`T extends (...args: infer P) => any`) or the constraint of a
    // type parameter (`<R extends { data: any[] }>`), any matches whatever is there, and no value gets its type
    let previous = node
    for (
        let current: Node | null | undefined = parent;
        current && (current.type.startsWith('TS') || current.type === 'Identifier' || current.type === 'RestElement');
        previous = current, current = current.parent
    ) {
        if (current.type === 'TSConditionalType' && (current as { extendsType?: Node }).extendsType === previous) {
            return true
        }
        if (current.type === 'TSTypeParameter' && (current as { constraint?: Node }).constraint === previous) {
            return !typesValues(current.parent)
        }
    }
    return false
}

/** Whether the node is in the signature (the parameters and the return type, not the body) of one of the functions */
function inSignatureOf(node: Node, functions: ReadonlySet<Node>): boolean {
    let previous = node
    for (let current = node.parent; current; current = current.parent) {
        if (functions.has(current)) {
            return previous !== current.body
        }
        previous = current
    }
    return false
}

/** Whether the node is the type of a cast (`as any`, `<any>`), which casts-only-in-bridges checks */
function isCastTarget(node: Node): boolean {
    for (let current: Node | null | undefined = node, parent = node.parent; parent; current = parent, parent = parent.parent) {
        if ((parent.type === 'TSAsExpression' || parent.type === 'TSTypeAssertion') && parent.typeAnnotation === current) {
            return true
        }
        if (parent.type.startsWith('TS') && parent.type !== 'TSAsExpression' && parent.type !== 'TSTypeAssertion') {
            continue
        }
        return false
    }
    return false
}

const anyOnlyAsWildcard: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'any only as a wildcard: the argument of a type, or the branch of a conditional that detects any' },
        schema: listSchema('allow'),
    },
    create(context) {
        const allowed = listedSites(context, (context.options[0] as { allow?: readonly Bridge[] } | undefined)?.allow ?? [], 'any', 'allow')
        let implementations: ReadonlySet<Node> = new Set()
        let identityAliases: ReadonlyMap<string, number> = new Map()
        return {
            Program(program) {
                const found: Node[] = []
                overloadImplementationsOf(program.body as readonly Node[], found)
                implementations = new Set(found)
                identityAliases = identityAliasesOf(program)
            },
            TSAnyKeyword(node) {
                // The cast is the rule of casts-only-in-bridges, and the implementation of overloads of
                // overload-implementation-unknown
                if (isWildcard(node, identityAliases) || isCastTarget(node) || inSignatureOf(node, implementations) || allowed.listed(node)) {
                    return
                }
                context.report({
                    node,
                    message:
                        '`any` as the type of a value (a variable, a parameter, a return, a field, `any[]`, `Promise<any>`, `Readonly<any>`, a container in an `extends`, the constraint of a type parameter of a function or a class, a call) in `' +
                        enclosingFunctionName(node) +
                        '`: a value of type any turns the compiler off wherever it goes, a cast nobody sees. Write the type it has, `unknown` for what isn\'t checked yet, or `never` for the parameter of a function that accepts any function; any stays only as a wildcard, the argument of a type that does not give it back (`ValueSource<any, …>`) or the branch of a conditional that detects any. One that stays goes in the `allow` of this rule in .oxlintrc.json, by its file and declaration, with its reason (CLAUDE.md, "Lint").',
                })
            },
            'Program:exit': (program) => allowed.reportUnused(program),
        }
    },
}

// The implementation of overloads: its signature is unknown, never any

const overloadImplementationUnknown: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'The signature of the implementation of overloads has no any' },
        schema: listSchema('allow'),
    },
    create(context) {
        const allowed = listedSites(context, (context.options[0] as { allow?: readonly Bridge[] } | undefined)?.allow ?? [], 'any', 'allow')
        let implementations: ReadonlySet<Node> = new Set()
        return {
            Program(program) {
                const found: Node[] = []
                overloadImplementationsOf(program.body as readonly Node[], found)
                implementations = new Set(found)
            },
            TSAnyKeyword(node) {
                if (!inSignatureOf(node, implementations) || allowed.listed(node)) {
                    return
                }
                context.report({
                    node,
                    message:
                        '`any` in the signature of the implementation of overloads `' +
                        enclosingFunctionName(node) +
                        '`: the overloads say what it receives and gives, and the implementation, which nobody calls, takes `unknown` (or the type its body needs) and gives `unknown`; with any the body is not checked (src/COMPILER.md, "Less branching"). One that stays goes in the `allow` of this rule in .oxlintrc.json, by its file and its name, with its reason.',
                })
            },
            'Program:exit': (program) => allowed.reportUnused(program),
        }
    },
}

// never only as the empty type: no parameter declared never where it is called

/** The kinds of a signature that has parameters */
const SIGNATURES = new Set([
    'FunctionDeclaration',
    'FunctionExpression',
    'ArrowFunctionExpression',
    'TSDeclareFunction',
    'TSEmptyBodyFunctionExpression',
    'TSFunctionType',
    'TSConstructorType',
    'TSCallSignatureDeclaration',
    'TSConstructSignatureDeclaration',
    'TSMethodSignature',
])

/** The type a parameter is declared with: `x: T`, `...x: T`, `x = v` (or undefined) */
function parameterType(parameter: Node): Node | undefined {
    let current = parameter
    if (current.type === 'TSParameterProperty') {
        current = (current as { parameter?: Node }).parameter ?? current
    }
    if (current.type === 'AssignmentPattern' && current.left) {
        current = current.left
    }
    const annotation = current.typeAnnotation?.typeAnnotation
    return annotation ? unwrapTypeParentheses(annotation) : undefined
}

/** The signatures written in a type: a function or constructor type, and a call or construct signature of a type literal */
const TYPE_SIGNATURES = new Set(['TSFunctionType', 'TSConstructorType', 'TSCallSignatureDeclaration', 'TSConstructSignatureDeclaration'])

/** The aliases of never of a module, `type N = never`, also of another such alias, at its top level */
function neverAliasesOf(program: Node): Set<string> {
    const aliases: Node[] = []
    const body = program.body as readonly Node[]
    for (let i = 0, length = body.length; i < length; i++) {
        let statement = body[i]!
        if ((statement.type === 'ExportNamedDeclaration' || statement.type === 'ExportDefaultDeclaration') && statement.declaration) {
            statement = statement.declaration
        }
        if (statement.type === 'TSTypeAliasDeclaration' && statement.id?.name && !(statement as { typeParameters?: unknown }).typeParameters) {
            aliases.push(statement)
        }
    }
    const found = new Set<string>()
    for (let changed = true; changed;) {
        changed = false
        for (let i = 0, length = aliases.length; i < length; i++) {
            const alias = aliases[i]!
            if (!found.has(alias.id!.name!) && isNeverType(alias.typeAnnotation!, found)) {
                found.add(alias.id!.name!)
                changed = true
            }
        }
    }
    return found
}

/** Whether a type is never: the keyword, or an alias of never of the module */
function isNeverType(type: Node, neverAliases: ReadonlySet<string>): boolean {
    const current = unwrapTypeParentheses(type)
    if (current.type === 'TSNeverKeyword') {
        return true
    }
    return current.type === 'TSTypeReference' && current.typeName?.type === 'Identifier' && neverAliases.has(current.typeName.name!) && !current.typeArguments
}

/**
 * Whether a parameter never is the empty type where it is written: the rest of the top type of a function or a
 * constructor (`(...args: never) => unknown`, `abstract new (...args: never) => object`), in a constraint, in a
 * conditional or in an alias, which matches any function; or a parameter of a signature that gives never, which can't
 * be called
 */
function neverHasItsMeaning(signature: Node, parameter: Node): boolean {
    const returned = ((signature as { returnType?: Node | null }).returnType ?? undefined)?.typeAnnotation
    if (returned && unwrapTypeParentheses(returned).type === 'TSNeverKeyword') {
        return true
    }
    if (parameter.type !== 'RestElement' || !TYPE_SIGNATURES.has(signature.type)) {
        return false
    }
    let previous = signature
    for (let current = signature.parent; current; previous = current, current = current.parent) {
        if (current.type === 'TSTypeParameter' && (current as { constraint?: Node }).constraint === previous) {
            return true
        }
        if (current.type === 'TSConditionalType' || current.type === 'TSTypeAliasDeclaration') {
            return true
        }
        if (!current.type.startsWith('TS')) {
            return false
        }
    }
    return false
}

/**
 * What a parameter declares of never that nothing can be passed to: never itself (or an alias of it), an array of never
 * that isn't the rest (`(x: never[])`; `...options: never[]` takes no more arguments), a tuple with a never
 */
function neverParameterType(parameter: Node, neverAliases: ReadonlySet<string>): 'never' | 'array' | 'tuple' | undefined {
    const type = parameterType(parameter)
    if (!type) {
        return undefined
    }
    if (isNeverType(type, neverAliases)) {
        return 'never'
    }
    if (type.type === 'TSArrayType' && parameter.type !== 'RestElement' && isNeverType((type as { elementType: Node }).elementType, neverAliases)) {
        return 'array'
    }
    if (type.type === 'TSTupleType') {
        const elements = (type as { elementTypes?: readonly Node[] }).elementTypes ?? []
        for (let i = 0, length = elements.length; i < length; i++) {
            if (isNeverType(elements[i]!, neverAliases)) {
                return 'tuple'
            }
        }
    }
    return undefined
}

const neverOnlyAsEmpty: Rule = {
    meta: { type: 'problem', docs: { description: 'A parameter declared never only where never is the empty type' } },
    create(context) {
        let neverAliases: ReadonlySet<string> = new Set()
        const check = (signature: Node): void => {
            const params = (signature as { params?: readonly Node[] }).params ?? []
            for (let i = 0, length = params.length; i < length; i++) {
                const found = neverParameterType(params[i]!, neverAliases)
                if (found === undefined || (found === 'never' && neverHasItsMeaning(signature, params[i]!))) {
                    continue
                }
                context.report({
                    node: params[i]!,
                    message:
                        'A parameter declared ' +
                        (found === 'never' ? 'never' : found === 'array' ? 'an array of never' : 'a tuple with a never') +
                        ' in `' +
                        enclosingFunctionName(params[i]!) +
                        '`, a signature that is called: nothing can be passed to it, so what is passed only compiles through a cast, and a function type with it accepts any function unchecked. Declare the type it receives, or unknown (an implementation of overloads takes unknown); never is the empty type: the rest of the top type of a function or a constructor in a constraint, a conditional or an alias (`(...args: never) => unknown`), or a parameter of a signature that gives never and can\'t be called (src/COMPILER.md, "The top of a function parameter is never").',
                })
            }
        }
        const visitor: Visitor = {
            Program(program) {
                neverAliases = neverAliasesOf(program)
            },
        }
        for (const kind of SIGNATURES) {
            visitor[kind] = check
        }
        return visitor
    },
}

// A wildcard that has an alias is written with its alias

interface WildcardAlias {
    /** The wildcard as it is written, with its spaces collapsed: `LogicalValueSourceLike<any, any>` */
    readonly type: string
    readonly alias: string
    /** The module that declares the alias */
    readonly file: string
    /** Whether the alias is exported: one that isn't is asked for only in its module */
    readonly exported: boolean
}

const wildcardAlias: Rule = {
    meta: {
        type: 'suggestion',
        docs: { description: 'A wildcard that has an alias is written with its alias' },
        schema: [
            {
                type: 'object',
                properties: {
                    aliases: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: { type: { type: 'string' }, alias: { type: 'string' }, file: { type: 'string' }, exported: { type: 'boolean' } },
                            required: ['type', 'alias', 'file', 'exported'],
                            additionalProperties: false,
                        },
                    },
                },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const filename = normalizedPath(context.filename)
        const all = (context.options[0] as { aliases?: readonly WildcardAlias[] } | undefined)?.aliases ?? []
        // By the name of the type and the number of its arguments, all any: `LogicalValueSourceLike/2`
        const aliases = new Map<string, WildcardAlias>()
        for (let i = 0, length = all.length; i < length; i++) {
            if (all[i]!.exported || filename.endsWith(all[i]!.file)) {
                const match = /^([A-Za-z0-9_$]+)<(.*)>$/s.exec(all[i]!.type.replace(/\s+/g, ''))
                if (match) {
                    aliases.set(match[1] + '/' + String(match[2]!.split(',').length), all[i]!)
                }
            }
        }
        if (aliases.size === 0) {
            return {}
        }
        // The names the module imports under another name (`import { A as B }`: B is A), and its namespaces
        const importedAs = new Map<string, string>()
        const namespaces = new Set<string>()
        return {
            ImportSpecifier(node) {
                const imported = node.imported
                const local = (node as { local?: Node }).local
                if (imported && local?.name) {
                    importedAs.set(local.name, imported.name ?? String(imported.value))
                }
            },
            ImportNamespaceSpecifier(node) {
                const local = (node as { local?: Node }).local
                if (local?.name) {
                    namespaces.add(local.name)
                }
            },
            TSTypeReference(node) {
                const params = node.typeArguments?.params
                if (!params || params.length === 0) {
                    return
                }
                for (let i = 0, length = params.length; i < length; i++) {
                    if (unwrapTypeParentheses(params[i]!).type !== 'TSAnyKeyword') {
                        return
                    }
                }
                // The name of the type: as it is written, as it is imported, or read from a namespace (`base.X`)
                const typeName = node.typeName
                let name: string | undefined
                if (typeName?.type === 'Identifier') {
                    name = importedAs.get(typeName.name!) ?? typeName.name
                } else if (typeName?.type === 'TSQualifiedName' && typeName.left?.type === 'Identifier' && namespaces.has(typeName.left.name!)) {
                    name = typeName.right?.name
                }
                const alias = name === undefined ? undefined : aliases.get(name + '/' + String(params.length))
                if (!alias) {
                    return
                }
                // The declaration of the alias itself
                for (let current = node.parent; current; current = current.parent) {
                    if (current.type === 'TSTypeAliasDeclaration' && current.id?.name === alias.alias && filename.endsWith(alias.file)) {
                        return
                    }
                }
                context.report({
                    node,
                    message:
                        '`' +
                        alias.type +
                        '` has an alias: write `' +
                        alias.alias +
                        '` (' +
                        alias.file +
                        '), so the reader and the errors see one name for the wildcard, and a search finds every place that accepts it (src/CONVENTIONS.md §6).',
                })
            },
        }
    },
}

interface AllowedAssertion {
    readonly file: string
    readonly function: string
    readonly expression: string
    readonly reason: string
}

// A non-null assertion only where the code around it proves it: the element of an indexed loop over the same array,
// or the property of a for…in over the same object

/**
 * Whether, in the node, an assignment or an update writes the name, an assignment writes the array or object itself
 * (`this.items = …`), a delete removes one of its members, or a call or an assignment shrinks the array
 */
function writesOrShrinks(node: Node, name: string | undefined, arrayText: string, context: RuleContext): boolean {
    let found = false
    const visit = (current: unknown): void => {
        if (found || current === null || typeof current !== 'object') {
            return
        }
        if (Array.isArray(current)) {
            for (let i = 0, length = current.length; i < length; i++) {
                visit(current[i])
            }
            return
        }
        const n = current as Node
        if (
            (n.type === 'AssignmentExpression' && n.left?.type === 'Identifier' && n.left.name === name) ||
            (n.type === 'UpdateExpression' && n.argument?.type === 'Identifier' && n.argument.name === name) ||
            (n.type === 'AssignmentExpression' && arrayText !== '' && context.sourceCode.getText(n.left!) === arrayText)
        ) {
            found = true
            return
        }
        if (
            n.type === 'UnaryExpression' &&
            n.operator === 'delete' &&
            n.argument?.type === 'MemberExpression' &&
            arrayText !== '' &&
            context.sourceCode.getText(n.argument.object!) === arrayText
        ) {
            found = true
            return
        }
        if (
            n.type === 'AssignmentExpression' &&
            n.left?.type === 'MemberExpression' &&
            !n.left.computed &&
            n.left.property?.name === 'length' &&
            context.sourceCode.getText(n.left.object!) === arrayText
        ) {
            found = true
            return
        }
        if (
            n.type === 'CallExpression' &&
            n.callee?.type === 'MemberExpression' &&
            !n.callee.computed &&
            (n.callee.property?.name === 'pop' || n.callee.property?.name === 'shift' || n.callee.property?.name === 'splice') &&
            context.sourceCode.getText(n.callee.object!) === arrayText
        ) {
            found = true
            return
        }
        for (const key of Object.keys(n)) {
            if (key !== 'parent') {
                visit((n as unknown as Record<string, unknown>)[key])
            }
        }
    }
    visit(node)
    return found
}

function isNonNegativeIntegerLiteral(node: Node | null | undefined): boolean {
    return node?.type === 'Literal' && typeof node.value === 'number' && Number.isInteger(node.value) && node.value >= 0
}

/** The upper bound of `i < bound` (also as an operand of `&&`), or undefined */
function upperBoundOf(test: Node | undefined, index: string): Node | undefined {
    if (!test) {
        return undefined
    }
    if (test.type === 'LogicalExpression' && test.operator === '&&') {
        return upperBoundOf(test.left, index) ?? upperBoundOf(test.right, index)
    }
    if (test.type === 'BinaryExpression' && test.operator === '<' && test.left?.type === 'Identifier' && test.left.name === index) {
        return test.right
    }
    return undefined
}

/**
 * Whether no statement between the declaration and the loop, in the block of the declaration, writes or shrinks the
 * array; false when the loop isn't in that block
 */
function unchangedBetween(declarator: Node, loop: Node, arrayName: string | undefined, arrayText: string, context: RuleContext): boolean {
    const declaration = declarator.parent
    const block = declaration?.parent
    const body = block?.body
    if (!declaration || !Array.isArray(body)) {
        return false
    }
    const statements: readonly Node[] = body
    let inBlock: Node | null | undefined = loop
    while (inBlock && inBlock.parent !== block) {
        inBlock = inBlock.parent
    }
    const from = statements.indexOf(declaration)
    const to = inBlock ? statements.indexOf(inBlock) : -1
    if (from < 0 || to <= from) {
        return false
    }
    for (let i = from + 1; i < to; i++) {
        if (writesOrShrinks(statements[i]!, arrayName, arrayText, context)) {
            return false
        }
    }
    // The loop inside another statement: what runs in it before the loop counts too
    return inBlock === loop || !writesOrShrinks(inBlock!, arrayName, arrayText, context)
}

/** Whether the expression is `<array>.length`, directly or through a name declared with it in the declarations */
function isLengthOf(
    node: Node | undefined,
    arrayText: string,
    declarations: readonly Node[],
    context: RuleContext,
    loop: Node,
    arrayName: string | undefined,
): boolean {
    let bound = node
    if (bound?.type === 'Identifier') {
        const identifier = bound
        bound = undefined
        for (let i = 0, length = declarations.length; i < length; i++) {
            if (declarations[i]!.id?.name === identifier.name) {
                bound = declarations[i]!.init ?? undefined
            }
        }
        if (bound === undefined) {
            // A const declared before the loop: `const length = a.length`
            const definition = variableOf(context, identifier)?.defs[0]
            const declarator = definition?.node
            if (
                declarator?.type === 'VariableDeclarator' &&
                declarator.parent?.type === 'VariableDeclaration' &&
                declarator.parent.kind === 'const' &&
                unchangedBetween(declarator, loop, arrayName, arrayText, context)
            ) {
                bound = declarator.init ?? undefined
            }
        }
    }
    return bound?.type === 'MemberExpression' && !bound.computed && bound.property?.name === 'length' && context.sourceCode.getText(bound.object!) === arrayText
}

/** Whether the update only increases the index: `i++`, `++i`, `i += <a positive literal>` */
function isIncrease(update: Node | null | undefined, index: string): boolean {
    if (update?.type === 'UpdateExpression') {
        return update.operator === '++' && update.argument?.type === 'Identifier' && update.argument.name === index
    }
    return (
        update?.type === 'AssignmentExpression' &&
        update.operator === '+=' &&
        update.left?.type === 'Identifier' &&
        update.left.name === index &&
        update.right?.type === 'Literal' &&
        typeof update.right.value === 'number' &&
        update.right.value > 0
    )
}

/** Whether the loop is `for (let i = <n ≥ 0>, length = a.length; i < length; i++)` over the array, or `i < a.length` */
function isIndexedLoopOver(loop: Node, index: string, arrayText: string, arrayName: string | undefined, context: RuleContext): boolean {
    const init = loop.init
    if (init?.type !== 'VariableDeclaration') {
        return false
    }
    const declarations = init.declarations ?? []
    let counter: Node | undefined
    for (let i = 0, length = declarations.length; i < length; i++) {
        if (declarations[i]!.id?.name === index) {
            counter = declarations[i]
        }
    }
    if (!counter || !isNonNegativeIntegerLiteral(counter.init) || !isIncrease(loop.update, index)) {
        return false
    }
    return isLengthOf(upperBoundOf(loop.test, index), arrayText, declarations, context, loop, arrayName)
}

const nonNullWhereProven: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'A non-null assertion only where the code proves it, or in the allow list of the rule with its reason' },
        schema: [
            {
                type: 'object',
                properties: {
                    allow: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: { file: { type: 'string' }, function: { type: 'string' }, expression: { type: 'string' }, reason: { type: 'string' } },
                            required: ['file', 'function', 'expression', 'reason'],
                            additionalProperties: false,
                        },
                    },
                },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const allowed = (context.options[0] as { allow?: readonly AllowedAssertion[] } | undefined)?.allow ?? []
        const filename = normalizedPath(context.filename)
        const used = new Set<number>()
        const isProven = (member: Node): boolean => {
            const index = member.property
            if (member.type !== 'MemberExpression' || !member.computed || index?.type !== 'Identifier') {
                return false
            }
            const arrayText = context.sourceCode.getText(member.object!)
            const arrayName = member.object!.type === 'Identifier' ? member.object!.name : undefined
            for (let current = member.parent; current; current = current.parent) {
                if (current.type === 'FunctionDeclaration' || current.type === 'FunctionExpression' || current.type === 'ArrowFunctionExpression') {
                    return false
                }
                if (current.type === 'ForStatement' && current.init?.type === 'VariableDeclaration') {
                    const declarations = current.init.declarations ?? []
                    let declaresIndex = false
                    for (let i = 0, length = declarations.length; i < length; i++) {
                        if (declarations[i]!.id?.name === index.name) {
                            declaresIndex = true
                        }
                    }
                    if (!declaresIndex) {
                        continue
                    }
                    return (
                        isIndexedLoopOver(current, index.name!, arrayText, arrayName, context) &&
                        !writesOrShrinks(current.body as Node, index.name, arrayText, context) &&
                        (arrayName === undefined || !writesOrShrinks(current.body as Node, arrayName, arrayText, context))
                    )
                }
                if (current.type === 'ForInStatement') {
                    const left = current.left?.type === 'VariableDeclaration' ? current.left.declarations?.[0]?.id : current.left
                    if (left?.type === 'Identifier' && left.name === index.name) {
                        return (
                            context.sourceCode.getText(current.right!) === arrayText &&
                            !writesOrShrinks(current.body as Node, index.name, arrayText, context) &&
                            (arrayName === undefined || !writesOrShrinks(current.body as Node, arrayName, arrayText, context))
                        )
                    }
                }
            }
            return false
        }
        return {
            TSNonNullExpression(node) {
                const expression = node.expression as Node
                if (isProven(expression)) {
                    return
                }
                const text = context.sourceCode.getText(expression).replace(/\s+/g, ' ')
                const name = enclosingFunctionName(node)
                for (let i = 0, length = allowed.length; i < length; i++) {
                    if (filename.endsWith(allowed[i]!.file) && allowed[i]!.function === name && allowed[i]!.expression === text) {
                        used.add(i)
                        return
                    }
                }
                context.report({
                    node,
                    message:
                        'A `!` in `' +
                        name +
                        '` tells the compiler a value is there without proving it. Give the value a type that says it (a field that is never undefined, a check the compiler reads), or read the element in an indexed loop over the same array (`for (let i = 0, length = a.length; i < length; i++)`, `a[i]!`) or the property in a `for…in` over the same object; a `!` that stays goes in the `allow` list of this rule in .oxlintrc.json, with the file, the function, the expression and its reason (CLAUDE.md, "Lint").',
                })
            },
            'Program:exit'(program) {
                for (let i = 0, length = allowed.length; i < length; i++) {
                    if (filename.endsWith(allowed[i]!.file) && !used.has(i)) {
                        context.report({
                            node: program,
                            message:
                                'The `!` of `' +
                                allowed[i]!.expression +
                                '` in `' +
                                allowed[i]!.function +
                                '` allowed in .oxlintrc.json is no longer in this file: remove it from the list.',
                        })
                    }
                }
            },
        }
    },
}

// The tests: what the rules of the vitest plugin of oxlint would check, if they saw a `test` or an `expect` imported
// from another module than vitest (the tests import them from test/lib/testRunner.ts)

const TEST_FUNCTIONS = ['test', 'it', 'describe']

/** The name at the start of a chain of members and calls (`test.only.each(…)` → `test`) */
function rootNameOf(node: Node): string | undefined {
    let current = unwrap(node)
    while (current.type === 'MemberExpression' || current.type === 'CallExpression') {
        current = unwrap(current.type === 'MemberExpression' ? current.object! : current.callee!)
    }
    return current.type === 'Identifier' ? current.name : undefined
}

const noFocusedTests: Rule = {
    meta: { type: 'problem', docs: { description: 'No `.only` on a test or a group of tests' } },
    create(context) {
        return {
            MemberExpression(node) {
                if (memberName(node) !== 'only') {
                    return
                }
                const root = rootNameOf(node.object!)
                if (root !== undefined && TEST_FUNCTIONS.includes(root)) {
                    context.report({
                        node,
                        message: `\`${root}.only\` runs only this test (or group) and skips every other test of the file without a word: the rest of the file passes by not running. Remove \`.only\`: focusing is for a local run (\`--test-name-pattern\`), never committed.`,
                    })
                }
            },
        }
    },
}

function isExpectCall(node: Node): boolean {
    if (node.type !== 'CallExpression') {
        return false
    }
    const callee = unwrap(node.callee!)
    return callee.type === 'Identifier' && callee.name === 'expect'
}

/** Whether the value of an expression is awaited, returned, or the body of an arrow function */
function isAwaitedOrReturned(node: Node): boolean {
    let current = node
    let parent = current.parent
    while (parent && (parent.type === 'ParenthesizedExpression' || parent.type === 'TSAsExpression' || parent.type === 'TSNonNullExpression')) {
        current = parent
        parent = current.parent
    }
    if (parent?.type === 'ArrayExpression') {
        // An element of the array of `Promise.all([…])` or `Promise.allSettled([…])`, when that promise is awaited
        const call = parent.parent
        const callee = call?.type === 'CallExpression' ? unwrap(call.callee!) : undefined
        const name = callee ? memberName(callee) : undefined
        return (
            !!call &&
            call.arguments?.[0] === parent &&
            (name === 'all' || name === 'allSettled') &&
            unwrap(callee!.object!).type === 'Identifier' &&
            unwrap(callee!.object!).name === 'Promise' &&
            isAwaitedOrReturned(call)
        )
    }
    return (
        !!parent &&
        (parent.type === 'AwaitExpression' || parent.type === 'ReturnStatement' || (parent.type === 'ArrowFunctionExpression' && parent.body === current))
    )
}

const validExpect: Rule = {
    meta: { type: 'problem', docs: { description: 'An `expect(…)` calls a matcher, and one on `resolves` or `rejects` is awaited or returned' } },
    create(context) {
        return {
            CallExpression(node) {
                if (!isExpectCall(node)) {
                    return
                }
                // Up the chain of members: `expect(x).not.toBe`, `expect(p).rejects.toThrow`
                let current: Node = node
                let async = false
                while (current.parent && current.parent.type === 'MemberExpression' && current.parent.object === current) {
                    current = current.parent
                    const name = memberName(current)
                    if (name === 'resolves' || name === 'rejects') {
                        async = true
                    }
                }
                const parent = current.parent
                if (current === node || !parent || parent.type !== 'CallExpression' || parent.callee !== current) {
                    context.report({
                        node,
                        message:
                            'This `expect(…)` calls no matcher: it asserts nothing and always passes. Call a matcher (`toEqual`, `toThrow`, `rejects.toThrow`…) or remove it.',
                    })
                    return
                }
                if (async && !isAwaitedOrReturned(parent)) {
                    context.report({
                        node,
                        message:
                            'An `expect(…)` on `resolves` or `rejects` gives a promise: without `await` (or `return`) the test ends before the assertion runs, and its failure is lost. Await it.',
                    })
                }
            },
        }
    },
}

// SQL written by a query runner

// The first word of a statement, in lower or in upper case (`SELECT`), followed by a space: a word alone ('insert',
// 'delete') is a name of the library, and a capital and then lower case (`Set the session…`) a sentence of a message. In
// a template, an expression stands as a word of the SQL (`select ${columns}`, `select${columns}`)
const SQL_KEYWORDS =
    'select|with|insert|update|delete|merge|do|pragma|set|declare|exec|execute|call|show|values|create|drop|alter|explain|begin|commit|rollback|savepoint|release|start'
const SQL_START = new RegExp('^(' + SQL_KEYWORDS + '|' + SQL_KEYWORDS.toUpperCase() + ')\\s')
const TRANSACTION =
    /^(begin|commit|rollback|savepoint|release|start transaction|set transaction|set session characteristics as transaction|set (session )?transaction)\b/i
// Whitespace that starts with a line break: the start of an SQL text written on its own lines
const LEADING_LINES = /^[ \t]*\r?\n\s*/

/**
 * The statement of the text that isn't of a transaction, or undefined: each statement of a text with several
 * (`begin; select …`) is checked
 */
function statementNotOfATransaction(text: string): string | undefined {
    const statements = text.replace(LEADING_LINES, '').split(';')
    for (let i = 0, length = statements.length; i < length; i++) {
        // The first statement isn't trimmed: a text that starts with a space is a piece of a message (' with index ')
        const statement = i === 0 ? statements[i]! : statements[i]!.trimStart()
        if (SQL_START.test(statement) && !TRANSACTION.test(statement)) {
            return statement
        }
    }
    return undefined
}

interface AllowedSql {
    readonly file: string
    readonly sql: string
    readonly reason: string
}

const sqlLiteralInRunner: Rule = {
    meta: {
        type: 'problem',
        docs: { description: 'A query runner sends only the query the user asked for: no SQL of its own but the transaction' },
        schema: [
            {
                type: 'object',
                properties: {
                    allow: {
                        type: 'array',
                        items: {
                            type: 'object',
                            properties: { file: { type: 'string' }, sql: { type: 'string' }, reason: { type: 'string' } },
                            required: ['file', 'sql', 'reason'],
                            additionalProperties: false,
                        },
                    },
                },
                additionalProperties: false,
            },
        ],
    },
    create(context) {
        const allowed = (context.options[0] as { allow?: readonly AllowedSql[] } | undefined)?.allow ?? []
        const filename = context.filename.split('\\').join('/')
        const check = (node: Node, text: string): void => {
            const sql = statementNotOfATransaction(text)
            if (sql === undefined) {
                return
            }
            for (let i = 0, length = allowed.length; i < length; i++) {
                if (filename.endsWith(allowed[i]!.file) && sql.startsWith(allowed[i]!.sql)) {
                    return
                }
            }
            context.report({
                node,
                message:
                    'The library sends to the database only the query the user asked for (and the statements of a transaction): no probe, no `select changes()`, nothing to read a state. Read what you need from what the driver already gives; when it gives nothing, document the gap in test/LIMITATIONS.md. A known exception goes in the `allow` list of this rule in .oxlintrc.json, with its reason (CLAUDE.md, "The library\'s golden rule").',
            })
        }
        return {
            Literal(node) {
                if (typeof node.value === 'string') {
                    check(node, node.value)
                }
            },
            TemplateLiteral(node) {
                const quasis = node.quasis!
                let text = ''
                // A template that starts with an expression (`${prefix}select …`): the SQL may start after it, so only
                // the text after that expression is checked
                let afterTheFirstExpression = ''
                for (let i = 0, length = quasis.length; i < length; i++) {
                    const piece = String((quasis[i]!.value as { cooked?: string } | undefined)?.cooked ?? '')
                    text += (i > 0 ? ' x ' : '') + piece
                    if (i > 0) {
                        afterTheFirstExpression += (i > 1 ? ' x ' : '') + piece
                    }
                }
                check(node, quasis.length > 1 && text.startsWith(' x ') ? afterTheFirstExpression : text)
            },
        }
    },
}

// What isn't ours: a global, the runtime, a driver

/** Whether an import is of a package (a driver, `node:*`, `bun:*`…): not relative, not an alias of the repository (`#…`) */
function isImportOfAPackage(definition: Definition): boolean {
    if (definition.type !== 'ImportBinding') {
        return false
    }
    let declaration: Node | null | undefined = definition.node
    while (declaration && declaration.type !== 'ImportDeclaration') {
        declaration = declaration.parent
    }
    const source = declaration ? String((declaration as { source?: Node }).source?.value) : '.'
    return !source.startsWith('.') && !source.startsWith('#')
}

/**
 * Whether a declaration holds always the value of its initializer: a `const`, or a `let`/`var` that nothing assigns
 * again (`let defaults = pg.defaults` is an alias as much as a `const`)
 */
function isAliasDeclaration(variable: Variable, definition: Definition): boolean {
    if (definition.type !== 'Variable' || !definition.node.init) {
        return false
    }
    if (definition.node.parent?.kind === 'const') {
        return true
    }
    for (let i = 0, length = variable.references.length; i < length; i++) {
        const reference = variable.references[i]!
        if (reference.isWrite() && !reference.init) {
            return false
        }
    }
    return true
}

/**
 * Whether an object is the prototype of another reached from an instance: `x.__proto__`, `x.constructor.prototype`,
 * `Object.getPrototypeOf(x)`, `Reflect.getPrototypeOf(x)`. That prototype is shared by every value of its class, a
 * class of the runtime or of a driver as much as one of ours
 */
function isPrototypeOfAnInstance(context: RuleContext, node: Node): boolean {
    if (node.type === 'CallExpression') {
        const callee = unwrap(node.callee!)
        return (
            memberName(callee) === 'getPrototypeOf' &&
            unwrap(callee.object!).type === 'Identifier' &&
            (unwrap(callee.object!).name === 'Object' || unwrap(callee.object!).name === 'Reflect') &&
            isForeign(context, callee.object!)
        )
    }
    const name = memberName(node)
    return name === '__proto__' || (name === 'prototype' && memberName(unwrap(node.object!)) === 'constructor')
}

/**
 * Whether the value an expression reaches is not ours: a global of the environment (a name without a declaration), an
 * import of a package, a name declared with one of them (`const defaults = pg.defaults`, or a `let` nothing assigns
 * again), or the prototype of an instance (`x.__proto__`, `Object.getPrototypeOf(x)`). What another call or a `new`
 * gives is a value of its own (`new pg.Client()`), and so is a parameter
 */
function isForeign(context: RuleContext, node: Node, depth = 0): boolean {
    let current = unwrap(node)
    if (isPrototypeOfAnInstance(context, current)) {
        return true
    }
    while (current.type === 'MemberExpression') {
        current = unwrap(current.object!)
        if (isPrototypeOfAnInstance(context, current)) {
            return true
        }
    }
    if (current.type !== 'Identifier' || depth > 5) {
        return false
    }
    const variable = variableOf(context, current)
    if (!variable) {
        return true
    }
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        if (isImportOfAPackage(definition)) {
            return true
        }
        if (isAliasDeclaration(variable, definition) && isForeign(context, definition.node.init!, depth + 1)) {
            return true
        }
    }
    return false
}

/** `a.b.c` of a member written with names; '' for anything else */
function pathOf(node: Node): string {
    const current = unwrap(node)
    if (current.type === 'Identifier') {
        return current.name!
    }
    const name = memberName(current)
    const object = name === undefined ? '' : pathOf(current.object!)
    return object === '' ? '' : object + '.' + name
}

interface Origin {
    /** The package of the import, or undefined for a global of the environment */
    readonly source: string | undefined
    /** The names from the package (`types.setTypeParser` of `pg`) or from the global (`process.on`) */
    readonly path: readonly string[]
}

/**
 * Where a member written with names comes from, through the aliases: `pg.types.setTypeParser` with
 * `import pg from 'pg'`, `import { types } from 'pg'` or `const t = pg.types` is `types.setTypeParser` of `pg`; `p.on`
 * with `const p = process` is `process.on` of the environment. Undefined for what isn't a global nor an import of a
 * package
 */
function originOf(context: RuleContext, node: Node, depth = 0): Origin | undefined {
    const names: string[] = []
    let current = unwrap(node)
    while (current.type === 'MemberExpression') {
        const name = current.computed
            ? unwrap(current.property!).type === 'Literal' && typeof unwrap(current.property!).value === 'string'
                ? String(unwrap(current.property!).value)
                : undefined
            : current.property!.name
        if (name === undefined) {
            return undefined
        }
        names.unshift(name)
        current = unwrap(current.object!)
    }
    if (current.type !== 'Identifier' || depth > 5) {
        return undefined
    }
    const variable = variableOf(context, current)
    if (!variable) {
        if (current.name === 'globalThis' && names.length > 0) {
            return { source: undefined, path: names }
        }
        return { source: undefined, path: [current.name!, ...names] }
    }
    for (let i = 0, length = variable.defs.length; i < length; i++) {
        const definition = variable.defs[i]!
        if (isImportOfAPackage(definition)) {
            let declaration: Node | null | undefined = definition.node
            while (declaration && declaration.type !== 'ImportDeclaration') {
                declaration = declaration.parent
            }
            const source = String((declaration as { source?: Node } | null | undefined)?.source?.value)
            const imported = definition.node.type === 'ImportSpecifier' ? definition.node.imported : undefined
            const importedName = imported ? String(imported.name ?? imported.value) : undefined
            // A default import of a package of CommonJS is its whole module, as a namespace import
            return { source, path: importedName === undefined || importedName === 'default' ? names : [importedName, ...names] }
        }
        if (isAliasDeclaration(variable, definition)) {
            const origin = originOf(context, definition.node.init!, depth + 1)
            if (!origin) {
                return undefined
            }
            if (definition.node.id === definition.name) {
                return { source: origin.source, path: [...origin.path, ...names] }
            }
            // `const { types } = pg`
            const property = definition.name.parent
            if (property?.type === 'Property' && property.parent === definition.node.id && !property.computed && property.key?.type === 'Identifier') {
                return { source: origin.source, path: [...origin.path, property.key.name!, ...names] }
            }
            return undefined
        }
    }
    return undefined
}

/** The process of `process`, `globalThis.process` or an import of `node:process` (`process`), as an origin */
function processPathOf(origin: Origin): readonly string[] | undefined {
    if (origin.source === undefined) {
        return origin.path[0] === 'process' ? origin.path.slice(1) : undefined
    }
    return origin.source === 'node:process' || origin.source === 'process' ? origin.path : undefined
}

const MUTATING_CALLS: Readonly<Record<string, readonly string[]>> = {
    Object: ['defineProperty', 'defineProperties', 'assign', 'setPrototypeOf'],
    Reflect: ['set', 'defineProperty', 'deleteProperty', 'setPrototypeOf'],
}
const LISTENING_CALLS = ['on', 'once', 'addListener', 'prependListener', 'prependOnceListener']
const PROCESS_EVENTS = ['unhandledRejection', 'uncaughtException']
/** What changes, for the whole process, how the unhandled errors end it */
const PROCESS_SETTINGS = ['setUncaughtExceptionCaptureCallback']

/**
 * The methods of the drivers (and the packages they use) that change a setting of the whole process: every connection
 * of any code of the process sees it. By package, the path from its import
 */
const DRIVER_SETTINGS: Readonly<Record<string, readonly string[]>> = {
    pg: ['types.setTypeParser'],
    'pg-types': ['setTypeParser'],
    mysql2: ['setMaxParserCache', 'clearParserCache'],
    'mysql2/promise': ['setMaxParserCache', 'clearParserCache'],
    mssql: ['map.register', 'valueHandler.set', 'valueHandler.delete', 'valueHandler.clear'],
    oracledb: ['initOracleClient', 'registerProcessConfigurationHook', 'registerConfigurationProviderHook', 'traceHandler.setTraceInstance'],
    'bun:sqlite': ['Database.setCustomSQLite'],
    'synchronous-promise': ['SynchronousPromise.installGlobally', 'SynchronousPromise.uninstallGlobally'],
}

const FOREIGN_MUTATION_MESSAGE =
    'Not ours (a global, the runtime or a driver): changed here, any other test of the same worker sees it through an `await`, and the one that fails is not the one that changed it. Test the observable behaviour, use what the API lets inject, or run the case in a process of its own (test/lib/ownProcess.ts, with its script in an `ownProcess/` folder next to the test). An installation that gives the runtime what it lacks goes in .oxlintrc.json with its reason (test/lib/lint/README.md).'

const noForeignMutation: Rule = {
    meta: {
        type: 'problem',
        docs: {
            description:
                'No change of a global, of the runtime, of a prototype reached from an instance or of a setting of a driver for the whole process, nor a listener of the unhandled errors of the process',
        },
        schema: [{ type: 'object', properties: { allow: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }],
    },
    create(context) {
        // Members that the files of an override may change, written as a path (`process.exitCode`)
        const allow = (context.options[0] as { allow?: readonly string[] } | undefined)?.allow ?? []
        const report = (node: Node): void => {
            context.report({ node, message: FOREIGN_MUTATION_MESSAGE })
        }
        // `x.constructor.prototype` itself (`= …`, `delete`) is the prototype every later instance of the class gets
        const isForeignMember = (node: Node | null | undefined): boolean =>
            !!node &&
            unwrap(node).type === 'MemberExpression' &&
            !allow.includes(pathOf(node)) &&
            (isForeign(context, unwrap(node).object!) ||
                (memberName(unwrap(node)) === 'prototype' && memberName(unwrap(unwrap(node).object!)) === 'constructor'))
        return {
            AssignmentExpression(node) {
                if (isForeignMember(node.left)) {
                    report(node)
                }
            },
            UpdateExpression(node) {
                if (isForeignMember(node.argument)) {
                    report(node)
                }
            },
            UnaryExpression(node) {
                if (node.operator === 'delete' && isForeignMember(node.argument)) {
                    report(node)
                }
            },
            CallExpression(node) {
                const callee = unwrap(node.callee!)
                const first = node.arguments![0]
                const name = memberName(callee)
                if (name !== undefined) {
                    const object = unwrap(callee.object!)
                    if (object.type === 'Identifier' && MUTATING_CALLS[object.name!]?.includes(name) && isForeign(context, object)) {
                        if (first && isForeign(context, first)) {
                            report(node)
                        }
                        return
                    }
                }
                const origin = originOf(context, callee)
                if (!origin || origin.path.length === 0) {
                    return
                }
                const ofProcess = processPathOf(origin)
                const method = origin.path[origin.path.length - 1]!
                if (
                    ofProcess !== undefined &&
                    ofProcess.length === 1 &&
                    (PROCESS_SETTINGS.includes(method) ||
                        (LISTENING_CALLS.includes(method) && first && first.type === 'Literal' && PROCESS_EVENTS.includes(String(first.value))))
                ) {
                    report(node)
                    return
                }
                if (origin.source !== undefined && DRIVER_SETTINGS[origin.source]?.includes(origin.path.join('.'))) {
                    report(node)
                }
            },
        }
    },
}

const plugin = {
    meta: { name: 'ts-sql-query' },
    rules: {
        'no-export-all': noExportAll,
        'no-array-callback': noArrayCallback,
        'indexed-loops': indexedLoops,
        'no-temporary-spread': noTemporarySpread,
        'module-without-side-effects': moduleWithoutSideEffects,
        'no-field-initializer': noFieldInitializer,
        'no-hash-private': noHashPrivate,
        'no-prefixed-names': noPrefixedNames,
        'typed-operation-names': typedOperationNames,
        'impl-written-in-constructor': implWrittenInConstructor,
        'no-underscore-import': noUnderscoreImport,
        'sql-literal-in-runner': sqlLiteralInRunner,
        'no-void-call': noVoidCall,
        'no-foreign-mutation': noForeignMutation,
        'no-focused-tests': noFocusedTests,
        'valid-expect': validExpect,
        'no-global-promise': noGlobalPromise,
        'library-errors-only': libraryErrorsOnly,
        'marks-in-vocabulary': marksInVocabulary,
        'one-spelling': oneSpelling,
        'no-object-create': noObjectCreate,
        'non-null-where-proven': nonNullWhereProven,
        'casts-only-in-bridges': castsOnlyInBridges,
        'any-only-as-wildcard': anyOnlyAsWildcard,
        'overload-implementation-unknown': overloadImplementationUnknown,
        'wildcard-alias': wildcardAlias,
        'never-only-as-empty': neverOnlyAsEmpty,
    },
}

export default plugin
