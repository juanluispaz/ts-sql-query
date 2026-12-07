/** Whether the text takes at most that many bytes in UTF-8 (a lone surrogate takes 3, the U+FFFD that replaces it) */
function utf8LengthAtMost(text: string, maxBytes: number): boolean {
    const length = text.length
    if (length > maxBytes) {
        return false
    }
    if (length * 3 <= maxBytes) {
        return true
    }
    let bytes = 0
    for (let i = 0; i < length; i++) {
        const code = text.charCodeAt(i)
        if (code < 0x80) {
            bytes += 1
        } else if (code < 0x800) {
            bytes += 2
        } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
            bytes += 4
            i++
        } else {
            bytes += 3
        }
        if (bytes > maxBytes) {
            return false
        }
    }
    return true
}

/**
 * Whether the name fits in an identifier of PostgreSQL, which keeps the first 63 bytes of a longer one and silently drops
 * the rest: an alias that doesn't fit isn't the key of its column in the row
 */
export function fitsInPostgreSqlIdentifier(name: string): boolean {
    return utf8LengthAtMost(name, 63)
}
