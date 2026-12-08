// What the tools that follow the names of the operations of the SqlBuilder (the test SqlBuilderBoundary and the code
// indexer) ask of a type: the texts a type gives as names. Written once, so the test and the index read a name the same
// way.

import { type Type, TypeFlags } from 'typescript/async'

/**
 * The texts of a type that is a literal text, or a union of literal texts (with undefined or null): the names a type
 * gives. Undefined for any other type (a string, a union with a type that isn't a text)
 */
export async function literalTextsOf(type: Type): Promise<string[] | undefined> {
    const parts = type.isUnionType() ? await type.getTypes() : [type]
    const texts: string[] = []
    for (const part of parts) {
        if (part.isStringLiteralType()) {
            texts.push(part.value)
        } else if (!(part.flags & (TypeFlags.Undefined | TypeFlags.Null))) {
            return undefined
        }
    }
    return texts
}
