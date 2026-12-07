// The fixture of RecursiveTypes.test.ts: an alias that walks a structure (maps its keys) and refers to itself through
// an interface
export type Children<T> = { readonly [K in keyof T]: TreeNode<T[K]> }

export interface TreeNode<T> {
    readonly value: T
    readonly children: Children<T>
}
