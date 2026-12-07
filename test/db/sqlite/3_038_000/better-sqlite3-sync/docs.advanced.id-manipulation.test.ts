// Documentation snippets for the Public ids page (docs/advanced/id-manipulation.md): a data type of the user whose
// conversion turns the id of the database into a public text (signed with HMAC, or encrypted with AES-GCM), a public
// uuid kept in a column of its own, and the IDEncrypter of version 1, kept to read the ids it published.

import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { beforeAll, afterAll, beforeEach, describe, expect, test } from '../../../../lib/testRunner.js'
import { assertType, type Exact } from '../../../../lib/assertType.js'
import { IDEncrypter, isValidEncryptedID } from '#ts-sql-query/v1/extras/IDEncrypter'
import { DBConnection } from '../../domain/connection.js'
import { ctx } from './setup.js'
import { EqualableType, sync, Table } from '#ts-sql-query'
import type { DefaultTypeAdapter, SqlDataType, TypeAdapterValueFromDBContext, TypeAdapterValueToDBContext } from '#ts-sql-query'

// 32 bytes, as base64: fixed keys, so that the texts of the tests can be compared
const signingKey = Buffer.from('n7Qm3VtJb6l7p0lZ1q4E2x8m5c9W0aYdKf3sHr6uT1o=', 'base64')
const encryptionKey = Buffer.from('Xr4c0u8Jw2mN5bQ1sT7yV3eH6kL9pA0zD2fG4hJ6kL8=', 'base64')

function signingScheme(key: Buffer) {
    // doc-start
    function tagOf(purpose: string, id: string): string {
        return createHmac('sha256', key)
            .update(purpose + ':' + id)
            .digest()
            .subarray(0, 16)
            .toString('base64url')
    }

    function encodeId(purpose: string, id: bigint): string {
        const text = id.toString()
        return text + '.' + tagOf(purpose, text)
    }

    function decodeId(purpose: string, value: string): bigint {
        const match = /^([1-9][0-9]{0,18})\.([A-Za-z0-9_-]{22})$/.exec(value)
        if (!match || !timingSafeEqual(Buffer.from(match[2]!), Buffer.from(tagOf(purpose, match[1]!)))) {
            throw new Error('Invalid id: ' + value)
        }
        return BigInt(match[1]!)
    }
    // doc-end
    return { encodeId, decodeId }
}

function encryptionScheme(key: Buffer) {
    // doc-start
    function encodeId(purpose: string, id: bigint): string {
        const nonce = randomBytes(12)
        const cipher = createCipheriv('aes-256-gcm', key, nonce)
        cipher.setAAD(Buffer.from(purpose))
        const plain = Buffer.alloc(8)
        plain.writeBigInt64BE(id)
        const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
        return Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64url')
    }

    function decodeId(purpose: string, value: string): bigint {
        if (!/^[A-Za-z0-9_-]{48}$/.test(value)) {
            throw new Error('Invalid id: ' + value)
        }
        const data = Buffer.from(value, 'base64url')
        const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 })
        decipher.setAAD(Buffer.from(purpose))
        decipher.setAuthTag(data.subarray(20))
        // final() throws when the text was changed, or was made for another purpose or with another key
        const plain = Buffer.concat([decipher.update(data.subarray(12, 20)), decipher.final()])
        return plain.readBigInt64BE()
    }
    // doc-end
    return { encodeId, decodeId }
}

const signing = signingScheme(signingKey)
const encryption = encryptionScheme(encryptionKey)

// The functions the data type calls: the tests choose the implementation
let scheme: { encodeId(purpose: string, id: bigint): string; decodeId(purpose: string, value: string): bigint } = signing
function encodeId(purpose: string, id: bigint): string {
    return scheme.encodeId(purpose, id)
}
function decodeId(purpose: string, value: string): bigint {
    return scheme.decodeId(purpose, value)
}

// doc-start
abstract class PublicIdType<NAME extends string> extends EqualableType<string, NAME> {
    static override readonly sqlDataType: SqlDataType = { family: 'exact numeric', scale: 0, bytes: 8 }

    static override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        context.setRequestedType('bigint')
        return next.transformValueToDB(typeof value === 'string' ? decodeId(this.type, value) : value, context)
    }
    static override transformValueFromDB(value: unknown, context: TypeAdapterValueFromDBContext, next: DefaultTypeAdapter): unknown {
        context.setRequestedType('bigint')
        const id = next.transformValueFromDB(value, context)
        return typeof id === 'bigint' ? encodeId(this.type, id) : id
    }
}

abstract class CompanyIdType extends PublicIdType<'CompanyId'> {
    static override readonly type = 'CompanyId'
}
abstract class CustomerIdType extends PublicIdType<'CustomerId'> {
    static override readonly type = 'CustomerId'
}
// doc-end

// The company and the customer of the page are the organization and the project of the seed
const tCompany = new (class TCompany extends Table<DBConnection, 'TCompany'> {
    id = this.autogeneratedPrimaryKey('id', CompanyIdType)
    name = this.column('name', 'string')
    plan = this.column('plan', 'string')
    constructor() {
        super('organization')
    }
})()

const tCustomer = new (class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.autogeneratedPrimaryKey('id', CustomerIdType)
    name = this.column('name', 'string')
    companyId = this.column('organization_id', CompanyIdType)
    constructor() {
        super('project')
    }
})()

// The public id in a column of its own: the external_ref of the issues of the seed
const tIssue = new (class TIssue extends Table<DBConnection, 'TIssue'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    publicId = this.optionalColumn('external_ref', 'uuid')
    title = this.column('title', 'string')
    constructor() {
        super('issue')
    }
})()

// The two strings of 16 chars the page of version 1 used
const oldEncrypter = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')

// doc-start
function decodeIdDuringTransition(purpose: string, prefix: string, value: string): bigint {
    // A text of version 1 is 16 characters long after its prefix; a new one, 48
    if (value.length === prefix.length + 16 && isValidEncryptedID(value, prefix)) {
        return oldEncrypter.decrypt(value, prefix)
    }
    return decodeId(purpose, value)
}
// doc-end

describe(ctx.label, () => {
    beforeAll(() => ctx.up(), ctx.timeoutMs)
    afterAll(() => ctx.down(), ctx.timeoutMs)
    beforeEach(() => {
        ctx.reset()
        scheme = signing
    })

    test('docs:id-manipulation/signed-id-round-trip', () => {
        const text = signing.encodeId('CompanyId', 1n)
        expect(text).toMatchInlineSnapshot(`"1.p-oR4Ys5hugTJoyX6Vpecw"`)
        // The id, a dot and 22 characters: 16 bytes of the HMAC in base64url
        expect(signing.decodeId('CompanyId', text)).toBe(1n)
        // The same id always gives the same text
        expect(signing.encodeId('CompanyId', 1n)).toBe(text)
        // The longest id of 8 bytes: 19 digits, a dot and 22 characters
        const longest = signing.encodeId('CompanyId', 9223372036854775807n)
        expect(longest.length).toBe(42)
        expect(signing.decodeId('CompanyId', longest)).toBe(9223372036854775807n)
    })

    test('docs-extra:id-manipulation/signed-id-rejects-another-id-another-purpose-or-key', () => {
        const text = signing.encodeId('CompanyId', 1n)
        // Another number with the same signature
        expect(() => signing.decodeId('CompanyId', '2' + text.substring(1))).toThrow(/Invalid id/)
        // A leading zero is another text, so its signature isn't the one of the id
        expect(() => signing.decodeId('CompanyId', '0' + text)).toThrow(/Invalid id/)
        // The id of a company used as the id of a customer
        expect(() => signing.decodeId('CustomerId', text)).toThrow(/Invalid id/)
        // Another key
        expect(() => signingScheme(encryptionKey).decodeId('CompanyId', text)).toThrow(/Invalid id/)
        // A changed signature, of the same length
        const last = text[text.length - 1]!
        expect(() => signing.decodeId('CompanyId', text.slice(0, -1) + (last === 'A' ? 'B' : 'A'))).toThrow(/Invalid id/)
        // Not the shape of a signed id
        expect(() => signing.decodeId('CompanyId', '1')).toThrow(/Invalid id/)
        expect(() => signing.decodeId('CompanyId', '')).toThrow(/Invalid id/)
    })

    test('docs:id-manipulation/encrypted-id-round-trip', () => {
        const text = encryption.encodeId('CompanyId', 1n)
        // 36 bytes (12 of the nonce, 8 of the id, 16 of the tag) are 48 characters of base64url
        expect(text.length).toBe(48)
        expect(Buffer.from(text, 'base64url').toString('base64url')).toBe(text)
        expect(encryption.decodeId('CompanyId', text)).toBe(1n)
        // A new nonce each time: the same id gives another text, and both are decrypted
        const again = encryption.encodeId('CompanyId', 1n)
        expect(again).not.toBe(text)
        expect(encryption.decodeId('CompanyId', again)).toBe(1n)
        // The largest and the smallest id of 8 bytes
        expect(encryption.decodeId('CompanyId', encryption.encodeId('CompanyId', 9223372036854775807n))).toBe(9223372036854775807n)
        expect(encryption.decodeId('CompanyId', encryption.encodeId('CompanyId', -9223372036854775808n))).toBe(-9223372036854775808n)
    })

    test('docs-extra:id-manipulation/encrypted-id-rejects-tampered-another-purpose-or-key', () => {
        const text = encryption.encodeId('CompanyId', 1n)
        // Each character changed is rejected
        for (let i = 0; i < text.length; i++) {
            const changed = text.substring(0, i) + (text[i] === 'A' ? 'B' : 'A') + text.substring(i + 1)
            expect(() => encryption.decodeId('CompanyId', changed)).toThrow()
        }
        // The id of a company used as the id of a customer
        expect(() => encryption.decodeId('CustomerId', text)).toThrow()
        // Another key
        expect(() => encryptionScheme(signingKey).decodeId('CompanyId', text)).toThrow()
        // Not the shape of an encrypted id
        expect(() => encryption.decodeId('CompanyId', text.substring(1))).toThrow(/Invalid id/)
        expect(() => encryption.decodeId('CompanyId', text.substring(1) + '=')).toThrow(/Invalid id/)
    })

    test('docs:id-manipulation/public-id-type-select', async () => {
        const companyId = signing.encodeId('CompanyId', 1n)
        ctx.mockNext({ id: 1, name: 'Acme Corp' })

        // doc-start
        const company = sync(
            ctx.conn
                .selectFrom(tCompany)
                .where(tCompany.id.equals(companyId))
                .select({
                    id: tCompany.id,
                    name: tCompany.name,
                })
                .executeSelectOne(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select id as id, name as name from organization where id = ?1"`)
        // The id goes to the database as its number
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1n,
          ]
        `)
        assertType<Exact<typeof company, { id: string; name: string }>>()
        expect(company).toEqual({ id: companyId, name: 'Acme Corp' })
    })

    test('docs:id-manipulation/public-id-type-insert-returning', async () => {
        await ctx.withRollback(async () => {
            ctx.mockNext(3)

            // doc-start
            const id = sync(ctx.conn.insertInto(tCompany).values({ name: 'ACME', plan: 'free' }).returningLastInsertedId().executeInsert())
            // doc-end

            expect(ctx.lastSql).toMatchInlineSnapshot(`"insert into organization (name, plan) values (?1, ?2) returning id"`)
            assertType<Exact<typeof id, string>>()
            // The engine picks the number; the application receives its public text
            expect(signing.decodeId('CompanyId', id) > 0n).toBe(true)
        })
    })

    test('docs-extra:id-manipulation/public-id-type-encrypted-select-and-join', async () => {
        scheme = encryption
        const companyId = encryption.encodeId('CompanyId', 1n)
        ctx.mockNext([
            { id: 2, name: 'Internal tools', companyId: 1 },
            { id: 1, name: 'Marketing site', companyId: 1 },
        ])

        const customers = sync(
            ctx.conn
                .selectFrom(tCustomer)
                .where(tCustomer.companyId.equals(companyId))
                .select({
                    id: tCustomer.id,
                    name: tCustomer.name,
                    companyId: tCustomer.companyId,
                })
                .orderBy('name')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select id as id, name as name, organization_id as companyId from project where organization_id = ?1 order by name"`,
        )
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            1n,
          ]
        `)
        assertType<Exact<typeof customers, { id: string; name: string; companyId: string }[]>>()
        expect(customers.map((customer) => customer.name)).toEqual(['Internal tools', 'Marketing site'])
        expect(customers.map((customer) => encryption.decodeId('CustomerId', customer.id)).sort()).toEqual([1n, 2n])
        // Each row has its own text of the same company, none equal to the text of the query
        expect(customers.map((customer) => encryption.decodeId('CompanyId', customer.companyId))).toEqual([1n, 1n])
        expect(customers[0]!.companyId).not.toBe(customers[1]!.companyId)
        expect(customers[0]!.companyId).not.toBe(companyId)
    })

    test('docs-extra:id-manipulation/public-id-type-signed-same-text-on-every-row', async () => {
        const companyId = signing.encodeId('CompanyId', 1n)
        ctx.mockNext([
            { id: 1, companyId: 1 },
            { id: 2, companyId: 1 },
        ])

        const customers = sync(
            ctx.conn
                .selectFrom(tCustomer)
                .where(tCustomer.companyId.equals(companyId))
                .select({
                    id: tCustomer.id,
                    companyId: tCustomer.companyId,
                })
                .orderBy('id')
                .executeSelectMany(),
        )

        expect(customers.map((customer) => customer.companyId)).toEqual([companyId, companyId])
        expect(customers.map((customer) => customer.id)).toEqual([signing.encodeId('CustomerId', 1n), signing.encodeId('CustomerId', 2n)])
    })

    test('docs-extra:id-manipulation/public-id-type-rejects-an-invalid-text-without-sending-the-query', async () => {
        ctx.mockNext({ id: 1, name: 'Acme Corp' })
        const customerId = signing.encodeId('CustomerId', 1n)
        // The error doesn't escape synchronously: the promise of the execution rejects with it
        const execution = ctx.conn
            .selectFrom(tCompany)
            .where(tCompany.id.equals(customerId))
            .select({
                id: tCompany.id,
                name: tCompany.name,
            })
            .executeSelectOne()
        let error: unknown
        try {
            sync(execution)
        } catch (e) {
            error = e
        }
        expect(error).toBeInstanceOf(Error)
        expect(String(error)).toMatchInlineSnapshot(`"Error: Invalid id: 1.MJ-g6HNXqr3e7XHzmCIQMg"`)
        expect(ctx.lastSql).toBe('')
    })

    test('docs-extra:id-manipulation/public-id-type-null-passthrough', async () => {
        const tIssueAssignee = new (class TIssueAssignee extends Table<DBConnection, 'TIssueAssignee'> {
            id = this.autogeneratedPrimaryKey('id', 'int')
            assigneeId = this.optionalColumn('assignee_id', CustomerIdType)
            constructor() {
                super('issue')
            }
        })()
        ctx.mockNext([{ id: 1, assigneeId: 1 }, { id: 3 }])

        const rows = sync(
            ctx.conn
                .selectFrom(tIssueAssignee)
                .where(tIssueAssignee.id.in([1, 3]))
                .select({ id: tIssueAssignee.id, assigneeId: tIssueAssignee.assigneeId })
                .orderBy('id')
                .executeSelectMany(),
        )

        assertType<Exact<typeof rows, Array<{ id: number; assigneeId?: string }>>>()
        // Issue 3 has no assignee: null stays out of the conversion
        expect(rows).toEqual([{ id: 1, assigneeId: signing.encodeId('CustomerId', 1n) }, { id: 3 }])

        // A null sent goes to the database as null
        await ctx.withRollback(async () => {
            ctx.mockNext(1)
            const updated = sync(ctx.conn.update(tIssueAssignee).set({ assigneeId: null }).where(tIssueAssignee.id.equals(1)).executeUpdate())
            expect(ctx.lastSql).toMatchInlineSnapshot(`"update issue set assignee_id = ?1 where id = ?2"`)
            expect(ctx.lastParams).toMatchInlineSnapshot(`
              [
                null,
                1,
              ]
            `)
            expect(updated).toBe(1)
        })
    })

    test('docs-extra:id-manipulation/public-id-type-join-by-foreign-key', async () => {
        ctx.mockNext([
            { customerName: 'Internal tools', companyId: 1 },
            { customerName: 'Marketing site', companyId: 1 },
        ])

        const rows = sync(
            ctx.conn
                .selectFrom(tCustomer)
                .innerJoin(tCompany)
                .on(tCustomer.companyId.equals(tCompany.id))
                .where(tCompany.name.equals('Acme Corp'))
                .select({
                    customerName: tCustomer.name,
                    companyId: tCompany.id,
                })
                .orderBy('customerName')
                .executeSelectMany(),
        )

        expect(ctx.lastSql).toMatchInlineSnapshot(
            `"select project.name as customerName, organization.id as companyId from project inner join organization on project.organization_id = organization.id where organization.name = ?1 order by customerName"`,
        )
        assertType<Exact<typeof rows, { customerName: string; companyId: string }[]>>()
        const companyId = signing.encodeId('CompanyId', 1n)
        expect(rows).toEqual([
            { customerName: 'Internal tools', companyId },
            { customerName: 'Marketing site', companyId },
        ])
    })

    test('docs:id-manipulation/public-uuid-column-select', async () => {
        const publicId = '0a8f9c1e-1111-4222-8333-444455556666'
        ctx.mockNext({ publicId: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' })

        // doc-start
        const issue = sync(
            ctx.conn
                .selectFrom(tIssue)
                .where(tIssue.publicId.equals(publicId))
                .select({
                    publicId: tIssue.publicId,
                    title: tIssue.title,
                })
                .executeSelectOne(),
        )
        // doc-end

        expect(ctx.lastSql).toMatchInlineSnapshot(`"select external_ref as publicId, title as title from issue where external_ref = ?1"`)
        expect(ctx.lastParams).toMatchInlineSnapshot(`
          [
            "0a8f9c1e-1111-4222-8333-444455556666",
          ]
        `)
        expect(issue).toEqual({ publicId: '0a8f9c1e-1111-4222-8333-444455556666', title: 'Update hero copy' })
    })

    test('docs:id-manipulation/transition-accepts-both-formats', () => {
        scheme = encryption
        const prefix = 'co'
        // The text version 1 published for the company 1, and the new one
        const oldText = oldEncrypter.encrypt(1n, prefix)
        expect(oldText).toBe('coFJL3xTJZvP6Kd30d')
        const newText = encryption.encodeId('CompanyId', 1n)

        expect(decodeIdDuringTransition('CompanyId', prefix, oldText)).toBe(1n)
        expect(decodeIdDuringTransition('CompanyId', prefix, newText)).toBe(1n)
        // A text of neither format
        expect(() => decodeIdDuringTransition('CompanyId', prefix, 'co123')).toThrow(/Invalid id/)
        // A new text never looks like an old one: it is 48 characters long, and an old one with a prefix of 2, 18
        expect(isValidEncryptedID(newText, prefix)).toBe(false)
    })

    test('docs-extra:id-manipulation/v1-same-checksum-same-keystream', () => {
        // The ids 1 and 10 have the same checksum (the sum of their digits), so they are encrypted with the same key
        // and counter: their texts differ only where the ids differ
        expect(oldEncrypter.encrypt(1n)).toBe('uftSdCUhUTBQ0111')
        expect(oldEncrypter.encrypt(10n)).toBe('uftSdCUhUTtQ010d')
    })

    test('docs-extra:id-manipulation/v1-known-pair-forges-another-id-without-the-keys', () => {
        // From the text of id 1 alone, the text of id 10 (same checksum): flip the bits where the plain texts differ
        const known = oldEncrypter.encrypt(1n)
        const body = Buffer.from(known.substring(0, 12), 'base64')
        // The plain text is the id in 8 bytes followed by the checksum: the id is in byte 7
        body[7] = body[7]! ^ 0x01 ^ 0x0a
        const forgedBody = body.toString('base64').replace(/\+/g, '-').replace(/\//g, '_') + known.substring(12, 14)
        // The public checksum needs no key: try the 256 values
        let forged = ''
        for (let i = 0; i < 256; i++) {
            const candidate = forgedBody + i.toString(16).padStart(2, '0')
            if (isValidEncryptedID(candidate)) {
                forged = candidate
                break
            }
        }
        expect(forged).toBe('uftSdCUhUTtQ010d')
        expect(oldEncrypter.decrypt(forged)).toBe(10n)
    })

    test('docs-extra:id-manipulation/encrypter-round-trip', () => {
        const enc = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        const encrypted = enc.encrypt(1n)
        expect(encrypted).toBe('uftSdCUhUTBQ0111')
        expect(enc.decrypt(encrypted)).toBe(1n)
        expect(enc.decrypt(enc.encrypt(99999n))).toBe(99999n)
        expect(enc.decrypt(enc.encrypt(9007199254740993n))).toBe(9007199254740993n)
    })

    test('docs-extra:id-manipulation/encrypter-with-prefix', () => {
        const enc = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        const companyEnc = enc.encrypt(1n, 'co')
        expect(companyEnc).toBe('coFJL3xTJZvP6Kd30d')
        expect(enc.decrypt(companyEnc, 'co')).toBe(1n)
        expect(enc.encrypt(1n, 'cu')).not.toBe(companyEnc)
        expect(() => enc.decrypt(companyEnc, 'cu')).toThrow(/Invalid prefix/)
    })

    test('docs-extra:id-manipulation/decrypter-rejects-too-short-or-tampered', () => {
        const enc = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        expect(() => enc.decrypt('short')).toThrow(/Invalid id/)
        const encrypted = enc.encrypt(1n)
        const last = encrypted[encrypted.length - 1]!
        const tampered = encrypted.slice(0, -1) + (last === '0' ? '1' : '0')
        expect(() => enc.decrypt(tampered)).toThrow(/Invalid id/)
        expect(isValidEncryptedID(tampered)).toBe(false)
    })

    test('docs-extra:id-manipulation/is-valid-encrypted-id-false-for-wrong-prefix', () => {
        // A text encrypted with one prefix isn't valid for another
        const enc = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        const encryptedWithCo = enc.encrypt(1n, 'co')
        expect(isValidEncryptedID(encryptedWithCo, 'co')).toBe(true)
        expect(isValidEncryptedID(encryptedWithCo, 'cu')).toBe(false)
    })

    test('docs-extra:id-manipulation/decrypter-rejects-wrong-key-with-invalid-id', () => {
        // The public checksum (the last two characters) doesn't depend on the keys, so the text is well formed; the
        // other keys give another id, whose internal checksum doesn't match
        const encA = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        const encB = new IDEncrypter('60iP0h6vJoEaJo8c', '3zTvzr3p67VC61jm')
        const encrypted = encA.encrypt(1n)
        expect(isValidEncryptedID(encrypted)).toBe(true)
        expect(() => encB.decrypt(encrypted)).toThrow(/Invalid id/)
    })

    test('docs-extra:id-manipulation/encrypter-unsigned-64-bit-range-round-trip', () => {
        // 2^64 - 1 fits in 16 hex digits, so it still encrypts to the 16 characters (plus the prefix)
        const enc = new IDEncrypter('3zTvzr3p67VC61jm', '60iP0h6vJoEaJo8c')
        const maxUint64 = 18446744073709551615n
        const encrypted = enc.encrypt(maxUint64)
        expect(encrypted.length).toBe(16)
        expect(enc.decrypt(encrypted)).toBe(maxUint64)
        const prefixed = enc.encrypt(maxUint64, 'co')
        expect(prefixed.length).toBe(18)
        expect(enc.decrypt(prefixed, 'co')).toBe(maxUint64)
    })
})
