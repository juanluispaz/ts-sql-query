/**
 * The reserved words of a database (written in upper case, with A-Z, 0-9 and _), indexed to find a word in any case
 * without creating a string: by its length and its first character
 */
export interface ReservedWords {
    readonly words: { readonly [word: string]: boolean | undefined }
    readonly byLengthAndFirstChar: ReadonlyArray<readonly string[] | undefined>
}

export function reservedWordsOf(words: { readonly [word: string]: boolean | undefined }): ReservedWords {
    const byLengthAndFirstChar: Array<string[] | undefined> = []
    const keys = Object.keys(words)
    for (let i = 0, length = keys.length; i < length; i++) {
        const word = keys[i]!
        const index = word.length * 128 + word.charCodeAt(0)
        const sameIndex = byLengthAndFirstChar[index]
        if (sameIndex) {
            sameIndex.push(word)
        } else {
            byLengthAndFirstChar[index] = [word]
        }
    }
    return { words, byLengthAndFirstChar }
}

/** Whether the word, in any case, is one of the reserved words */
export function isReservedWord(reserved: ReservedWords, word: string): boolean {
    const length = word.length
    if (length === 0) {
        return false
    }
    for (let i = 0; i < length; i++) {
        if (word.charCodeAt(i) >= 0x80) {
            // Outside ASCII, the upper case can be an ASCII word ('ı' is 'I') or have another length ('ß' is 'SS')
            return word.toUpperCase() in reserved.words
        }
    }
    const candidates = reserved.byLengthAndFirstChar[length * 128 + upperAsciiCharCode(word.charCodeAt(0))]
    if (candidates === undefined) {
        return false
    }
    for (let i = 0, count = candidates.length; i < count; i++) {
        if (equalsInUpperCase(word, candidates[i]!, length)) {
            return true
        }
    }
    return false
}

function upperAsciiCharCode(code: number): number {
    return code >= 97 && code <= 122 ? code - 32 : code
}

/** Whether the ASCII word in upper case is the reserved word of the same length, whose first character is already the same */
function equalsInUpperCase(word: string, reservedWord: string, length: number): boolean {
    for (let i = 1; i < length; i++) {
        if (upperAsciiCharCode(word.charCodeAt(i)) !== reservedWord.charCodeAt(i)) {
            return false
        }
    }
    return true
}
