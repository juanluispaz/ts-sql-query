// The functions of SQLite's uuid extension (see sqliteFunctions.ts)

import { isObjectLike } from '../../../objects/plainObjects.js'

const hexDigits = '0123456789abcdef'

function uuidBytesToText(bytes: Uint8Array): string {
    let text = ''
    for (let i = 0; i < 16; i++) {
        if (i === 4 || i === 6 || i === 8 || i === 10) {
            text += '-'
        }
        text += hexDigits[bytes[i]! >> 4]! + hexDigits[bytes[i]! & 15]!
    }
    return text
}

/**
 * The 16 bytes of a UUID given as a blob of 16 bytes, or as a text of 32 hexadecimal digits, optionally between braces
 * and with dashes between them, as the uuid extension takes it; null otherwise
 */
function uuidBytesOf(value: unknown): Uint8Array | null {
    if (value instanceof Uint8Array) {
        return value.length === 16 ? value : null
    }
    if (typeof value !== 'string') {
        return null
    }
    let text = value
    if (text.startsWith('{') && text.endsWith('}')) {
        text = text.substring(1, text.length - 1)
    }
    text = text.replaceAll('-', '')
    if (!/^[0-9a-fA-F]{32}$/.test(text)) {
        return null
    }
    const bytes = new Uint8Array(16)
    for (let i = 0; i < 16; i++) {
        bytes[i] = parseInt(text.substring(i * 2, i * 2 + 2), 16)
    }
    return bytes
}

// The time and the counter of the last UUID generated, so the UUIDs generated in the same millisecond keep their order
let lastUuidTime = 0
let lastUuidCounter = 0

/**
 * A version 7 UUID (RFC 9562): the milliseconds since the epoch in its first 48 bits, the version, a 12-bit counter
 * that starts at a random value each millisecond and grows within it, the variant, and 62 random bits. For a runtime
 * that doesn't generate them (see uuidV7)
 */
function uuidV7OfTheLibrary(): string {
    const bytes = new Uint8Array(16)
    globalThis.crypto.getRandomValues(bytes)
    let time = Date.now()
    if (time > lastUuidTime) {
        lastUuidTime = time
        lastUuidCounter = ((bytes[6]! & 0x07) << 8) | bytes[7]!
    } else {
        lastUuidCounter++
        if (lastUuidCounter > 0xfff) {
            lastUuidTime++
            lastUuidCounter = 0
        }
        time = lastUuidTime
    }
    bytes[0] = Math.floor(time / 2 ** 40) & 0xff
    bytes[1] = Math.floor(time / 2 ** 32) & 0xff
    bytes[2] = (time >>> 24) & 0xff
    bytes[3] = (time >>> 16) & 0xff
    bytes[4] = (time >>> 8) & 0xff
    bytes[5] = time & 0xff
    bytes[6] = 0x70 | (lastUuidCounter >> 8)
    bytes[7] = lastUuidCounter & 0xff
    bytes[8] = 0x80 | (bytes[8]! & 0x3f)
    return uuidBytesToText(bytes)
}

// The generator of version 7 UUIDs of Bun, looked for the first time one is generated
let runtimeUuidV7: (() => string) | null | undefined

/**
 * A version 7 UUID: from Bun (Bun.randomUUIDv7) on Bun, else from the library. Node's randomUUIDv7 isn't used: the
 * UUIDs it generates in the same millisecond don't keep their order.
 */
export function uuidV7(): string {
    if (runtimeUuidV7 === undefined) {
        const bun: unknown = 'Bun' in globalThis ? globalThis.Bun : undefined
        if (isObjectLike(bun) && 'randomUUIDv7' in bun && typeof bun.randomUUIDv7 === 'function') {
            // Bun.randomUUIDv7() gives the text of the UUID, in hexadecimal by default
            runtimeUuidV7 = bun.randomUUIDv7 as () => string
        } else {
            runtimeUuidV7 = null
        }
    }
    return runtimeUuidV7 ? runtimeUuidV7() : uuidV7OfTheLibrary()
}

export function uuidStr(value: unknown): string | null {
    const bytes = uuidBytesOf(value)
    return bytes ? uuidBytesToText(bytes) : null
}

export function uuidBlob(value: unknown): Uint8Array | null {
    const bytes = uuidBytesOf(value)
    // A copy, so the blob given back is never the one received
    return bytes ? new Uint8Array(bytes) : null
}
