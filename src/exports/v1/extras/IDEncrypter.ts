// ts-sql-query/extras/IDEncrypter: the path of version 1, kept so that the ids already published by an application of
// version 1 can still be read. Version 2 dropped these names: AES-CTR with a keystream reused for every id hides the
// sequence of the ids but can be forged, so it is obfuscation, not encryption.
// The format of the texts is a contract with data already published: any change to the algorithm, the checksums, the
// rotation of the password and the initialization vector, or the alphabet makes every text made before unreadable.
// isValidEncryptedID and checksumString need nothing else of the module, so the user can copy them to the user
// interface.

import { createCipheriv, createDecipheriv } from 'node:crypto'
import { valueForMessage } from '../../../errors/valueForMessage.js'

const algorithm = 'aes-128-ctr'

const ENC: Record<string, string> = { '+': '-', '/': '_', '=': '.' }

const DEC: Record<string, string> = { '-': '+', _: '/', '.': '=' }

/** @deprecated It hides the sequence of the ids but can be forged: see the guide "Public ids" of the documentation to choose between obfuscating, encrypting, signing or a random public id. Keep it only to read the ids already published */
export class IDEncrypter {
    /** The template of the password of the encryption: the 16 chars of [A-Za-z0-9] given to the constructor */
    readonly password: string
    /** The template of the initialization vector: the string of 16 chars of [A-Za-z0-9] given to the constructor */
    readonly initializationVector: string

    /**
     * Create a new id encrypter
     *
     * @param password Must be a string of 16 chars of [A-Za-z0-9]
     * @param initializationVector Must be a string of 16 chars of [A-Za-z0-9]
     */
    constructor(password: string, initializationVector: string) {
        this.password = password
        this.initializationVector = initializationVector
    }

    /**
     * Encrypt the ID and returns an URL-safe base64 of 16 chars (plus the prefix), whose last two chars are a public
     * checksum
     *
     * @param id ID to encrypt
     */
    encrypt(id: bigint, prefix: string = ''): string {
        let idHex = id.toString(16)
        if (idHex.length < 16) {
            idHex = '0'.repeat(16 - idHex.length) + idHex
        }

        const cs = checksumValue(id, prefix)
        let csHex = cs.toString(16)
        if (csHex.length < 2) {
            csHex = '0' + csHex
        }

        const hex = idHex + csHex

        const cipher = createCipheriv(algorithm, this.shufflePassword(cs), this.shuffleIV(cs))
        const buffer = Buffer.from(hex, 'hex')
        const encrypted = cipher.update(buffer)
        const final = cipher.final()

        const result =
            Buffer.concat([encrypted, final])
                .toString('base64')
                .replace(/[+/=]/g, (c) => ENC[c]!) + csHex
        return prefix + result + checksumString(result, prefix)
    }

    /**
     * Decrypt an ID; it throws an Error when the text, its prefix or its checksums are not valid
     *
     * @param encryptedID ID encrypted
     */
    decrypt(encryptedID: string, prefix: string = ''): bigint {
        let encrypted = encryptedID
        if (encrypted.length < 16 + prefix.length) {
            throw new Error('Invalid id: ' + valueForMessage(encryptedID))
        }
        if (!encrypted.startsWith(prefix)) {
            throw new Error('Invalid prefix for id: ' + valueForMessage(encryptedID))
        }
        encrypted = encrypted.substring(prefix.length)

        const csString = encrypted.substring(encrypted.length - 2)
        encrypted = encrypted.substring(0, encrypted.length - 2)
        if (checksumString(encrypted, prefix) !== csString) {
            throw new Error('Invalid id: ' + valueForMessage(encryptedID))
        }

        const pcsHex = encrypted.substring(encrypted.length - 2)
        const pcs = BigInt('0x' + pcsHex)

        encrypted = encrypted.substring(0, encrypted.length - 2)
        encrypted = encrypted.replace(/[-_.]/g, (c) => DEC[c]!)

        const decipher = createDecipheriv(algorithm, this.shufflePassword(pcs), this.shuffleIV(pcs))
        const buffer = Buffer.from(encrypted, 'base64')
        const decrypted = decipher.update(buffer)
        const final = decipher.final()

        const hex = Buffer.concat([decrypted, final]).toString('hex')
        const icsHex = hex.substring(hex.length - 2)
        const idHex = hex.substring(0, hex.length - 2)

        const ics = BigInt('0x' + icsHex)
        const id = BigInt('0x' + idHex)

        const cs = checksumValue(id, prefix)

        if (ics !== cs || pcs !== cs) {
            throw new Error('Invalid id: ' + valueForMessage(encryptedID))
        }

        return id
    }

    private shufflePassword(cs: bigint): string {
        const password = this.password
        const n = Number(cs) % password.length
        return password.substring(n) + password.substring(0, n)
    }

    private shuffleIV(cs: bigint): string {
        const iv = this.initializationVector
        const n = Math.floor(Number(cs) / iv.length)
        return iv.substring(n) + iv.substring(0, n)
    }
}

function checksumValue(value: bigint, prefix: string): bigint {
    let sum = 0n
    if (prefix) {
        let charSum = 0
        for (let i = 0; i < prefix.length; i++) {
            charSum += prefix.charCodeAt(i)
        }
        sum = BigInt(charSum)
    }
    while (value) {
        sum += value % 10n
        value = value / 10n
    }
    return sum % 256n
}

function checksumString(value: string, prefix: string): string {
    let charSum = 0
    if (prefix) {
        for (let i = 0; i < prefix.length; i++) {
            charSum += prefix.charCodeAt(i)
        }
    }
    for (let i = 0; i < value.length; i++) {
        charSum += value.charCodeAt(i)
    }
    let sum = 0
    while (charSum) {
        sum += charSum % 10
        charSum = Math.floor(charSum / 10)
    }
    let hex = (sum % 256).toString(16)
    if (hex.length < 2) {
        hex = '0' + hex
    }
    return hex
}

/** @deprecated It goes with IDEncrypter, which can be forged: see the guide "Public ids" of the documentation. It tells whether the string can be an id encrypted by an IDEncrypter with the prefix given, from its length, the prefix and the public checksum of its last two chars, without decrypting it */
export function isValidEncryptedID(encryptedID: string, prefix: string = ''): boolean {
    let encrypted = encryptedID
    if (encrypted.length < 16 + prefix.length) {
        return false
    }
    if (!encrypted.startsWith(prefix)) {
        return false
    }
    encrypted = encrypted.substring(prefix.length)

    const csString = encrypted.substring(encrypted.length - 2)
    encrypted = encrypted.substring(0, encrypted.length - 2)
    if (checksumString(encrypted, prefix) !== csString) {
        return false
    }

    return true
}
