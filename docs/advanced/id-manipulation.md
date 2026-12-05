---
search:
  boost: 0.1
---
# Public ids

A sequential id says too much when it leaves your backend in a URL or a response: how many rows there are, how fast they grow, and which other ids exist, so anyone can try the next one. This page is a guide to the ways of giving the outside something other than that number, what each one protects and what it costs, and how each one is mapped with ts-sql-query, so that your queries keep working with the id as usual.

There are four ways, and they solve different problems:

- **Obfuscating** the number turns it into a text that looks random, with an algorithm anyone who knows it can undo.
- **Signing** the number keeps it visible and adds a signature: nobody can make up a valid id, but everybody sees the number.
- **Encrypting with authentication** hides the number and rejects any text you didn't produce, at the cost of a key to manage.
- **A random public id in a column of its own**, like a uuid, replaces the number outside, with no key at all.

None of them decides who can see a row: that is still a check of your code, see the next section.

## None of them replaces checking permissions

Accessing a row by an id that comes from the request, without checking that the user may access that row, is the vulnerability OWASP calls [Insecure Direct Object Reference (IDOR)](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html). An id that is hard to guess makes the attack harder, but OWASP's advice is to use such ids only as a defense in depth: "even with complex identifiers, access control checks are essential". An id also reaches other people, through a shared link, a log or a browser history. Each query that reads or changes a row the user asks for by its id still checks, in its `where`, that the row belongs to that user.

OWASP's cheat sheet also says "Avoid encrypting identifiers as it can be challenging to do so securely". That is why the recommendations below start with the random column, which needs no cryptography of yours.

## Choosing one

| | Obfuscated | Signed (HMAC) | Encrypted (AES-GCM) | Encrypted, deterministic (AES-SIV) | Random column (uuid) |
|---|---|---|---|---|---|
| Hides the number | Only from who doesn't know the algorithm | No | Yes | Yes | Yes (a v7 shows when the row was created) |
| Rejects an id made up by someone else | No | Yes | Yes | Yes | It can't be checked, but it can't be guessed either |
| The same id gives the same text | Yes | Yes | No: a new text each time | Yes | Yes: it is stored |
| Length of the text, as written below | Depends on the algorithm | 24 characters for id 1, up to 42 | 48 characters | 32 characters | 36 characters |
| Needs a key | The algorithm is the secret | Yes | Yes | Yes | No |
| Runtimes | Any | Node.js and Bun | Node.js and Bun | Node.js 26.8 or later | Any |
| In the database | The number, as today | The number, as today | The number, as today | The number, as today | A new column, with a unique index |

The lengths are those of the examples of this page: each text is base64url without padding, 4 characters for each 3 bytes, and its section says what bytes it has.

When in doubt:

- To stop ids from being guessed and nothing else, a **random column** is the simplest: no key, nothing to rotate, nothing to leak, and every text is stable.
- When adding a column isn't an option and the number may be seen, **signing** keeps the id stable and readable in logs, with a short text.
- When the number itself must stay hidden, **encryption with authentication**; choose between a new text on each read (AES-GCM, Node.js and Bun) and a stable text (AES-SIV, recent Node.js only).
- **Obfuscation** only hides the number from a casual look: don't rely on it for anything else.

## Obfuscating

An obfuscation is a reversible transformation without a real key: a shuffled alphabet, a fixed permutation of the bits, a cipher used in a way that doesn't protect it. The text is short and the same id always gives the same text, but whoever learns the algorithm, or deduces it from a few pairs of id and text, decodes every id and makes up valid texts for any number. It hides the count of rows from a casual look; it is not security. The `IDEncrypter` of version 1 turned out to be one: see [Coming from version 1](#coming-from-version-1-idencrypter).

## Signing with HMAC

The text is the number followed by a signature of it, an [HMAC](https://www.rfc-editor.org/rfc/rfc2104.html) computed with a secret key: `1.p-oR4Ys5hugTJoyX6Vpecw` is the id 1 and its signature. Without the key, nobody can compute the signature of another number, so a text you didn't produce is rejected; the number is visible, so the count of rows and the order of creation are not hidden. The same id always gives the same text.

What it costs:

- **Length.** The signature in the example below is the first 16 bytes of an HMAC-SHA-256, which is half of its output, the shortest [RFC 2104 § 5](https://www.rfc-editor.org/rfc/rfc2104.html#section-5) recommends; 16 bytes are 22 characters of base64url. With the number and a dot, id 1 is 24 characters long, and the largest integer of 8 bytes, of 19 digits, 42.
- **The key.** 32 random bytes, the length of the output of SHA-256, since a shorter key "is strongly discouraged" ([RFC 2104 § 3](https://www.rfc-editor.org/rfc/rfc2104.html#section-3)). Use it for nothing else, and keep it out of the code, like any other secret.
- **Rotating the key** invalidates every text already published (links, bookmarks, ids stored by others), unless you keep accepting the old key for a while.
- **If the key leaks**, anyone can sign any number: the ids are as guessable as plain numbers, and only your permission checks remain.
- **The database** keeps the number: its index, its order and its foreign keys don't change. A query by the text is a query by the number, after checking the signature.

## Encrypting with authentication

An authenticated encryption hides the number and rejects any text that wasn't produced with the key. Encryption alone isn't enough: in a mode like CTR, changing bits of a known text changes the same bits of the number decrypted, so whoever knows one pair of id and text can make up others ([NIST SP 800-38D, Appendix A](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf)). An authenticated mode adds a tag that the decryption checks.

**AES-GCM** ([NIST SP 800-38D](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf)) is available in Node.js and Bun. Each encryption needs a nonce never used before with the same key: if one is repeated, the implementation "may be vulnerable to the forgery attacks" (§ 8). The example below uses a random nonce of 12 bytes, the length the recommendation favours (§ 5.2.1.1). What it costs:

- **A new text each time.** The same id read twice gives two different texts, and both are decrypted to the same id. Your code can't compare two ids by their text, nor use the text as the key of a cache, and the URL of a row changes each time it is shown (the old ones keep working).
- **Length.** 12 bytes of nonce, 8 of the id and 16 of the tag are 36 bytes, 48 characters of base64url.
- **The limit of the key.** With random nonces, a key encrypts at most 2^32 times (§ 8.3). The library encrypts each id it reads, in every row of every query, so a busy application reaches that limit: rotate the key before, and keep the old ones to decrypt the texts already published.
- **The key.** 32 random bytes for AES-256, used for nothing else. If it leaks, anyone decrypts every id published and makes up valid texts for any number.

**AES-SIV** ([RFC 5297](https://www.rfc-editor.org/rfc/rfc5297.html)) is a deterministic authenticated encryption: the same id always gives the same text, and an observer learns only that two texts are the same id ([§ 1.3.2](https://www.rfc-editor.org/rfc/rfc5297.html#section-1.3.2)). Its output is "a 128-bit synthetic initialization vector and ciphertext whose length is equal to the length of the plaintext" (§ 2.6): 16 and 8 bytes, 32 characters. It has no nonce to repeat: the same id always gives the same text, so encrypting it again adds nothing to what an observer sees. `node:crypto` offers it from Node.js 26.8.0 (`aes-256-siv`, with a key of 64 bytes, see [SIV and GCM-SIV modes](https://nodejs.org/api/crypto.html#siv-and-gcm-siv-modes)); Bun 1.4 doesn't (`crypto.getCiphers()` doesn't list it), so choose it only if every runtime of your application has it.

In both cases the database keeps the number, as with signing, and the [associated data](https://nodejs.org/api/crypto.html#ciphersetaadbuffer-options) can bind each text to its table, so that the id of a company isn't accepted as the id of a customer.

## A random public id in a column of its own

The row keeps its number for the joins and the foreign keys, and gets a second, random identifier, the only one that leaves the backend. Nothing is computed: the text is a column, read and compared as any other.

- **uuid v4** has 122 random bits ([RFC 9562 § 5.4](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.4)); `randomUUID()` of `node:crypto` makes one with a cryptographic random generator, and PostgreSQL with `gen_random_uuid()`.
- **uuid v7** starts with the time of creation in milliseconds, 48 bits, followed by 74 random bits ([RFC 9562 § 5.7](https://www.rfc-editor.org/rfc/rfc9562.html#section-5.7)); a generator may use some of them for a finer fraction of the time, as `uuidv7()` of PostgreSQL does. Its values are created in order, which keeps the index compact, where random values like those of v4 "have poor database-index locality" ([RFC 9562 § 2.1](https://www.rfc-editor.org/rfc/rfc9562.html#section-2.1)); in exchange, anyone who sees it knows when the row was created. `randomUUIDv7()` of `node:crypto` makes one from Node.js 26.1.0, and in Bun; PostgreSQL 18 has [`uuidv7()`](https://www.postgresql.org/docs/18/functions-uuid.html).

What it costs: a column and a unique index on it, and 36 characters of text. There is no key to rotate or to leak, and the same row always has the same public id. A query by the public id uses its index; a join still uses the number. RFC 9562 warns that implementations "SHOULD NOT assume that UUIDs are hard to guess" and that a uuid "MUST NOT be used as security capabilities" ([§ 8](https://www.rfc-editor.org/rfc/rfc9562.html#section-8)): it is hard to guess only when its random bits come from a cryptographic random generator ([§ 6.9](https://www.rfc-editor.org/rfc/rfc9562.html#section-6.9)), and even then the permission check decides.

## What each one costs, side by side

| | Obfuscated | Signed | Encrypted | Random column |
|---|---|---|---|---|
| Work on each id read or sent | The algorithm | One HMAC | One encryption or decryption | None |
| Index and order in the database | Unchanged | Unchanged | Unchanged | A new unique index; a v4 is inserted at random places of it |
| Order of the texts in your code | Not the order of the ids | Not the order of the ids (`'10.…'` before `'2.…'`) | None | v7: order of creation; v4: none |
| Search by part of the text (`like`) | No: the text isn't in the database | No | No | Yes, it is a column |
| Rotating the key | Changes every text | Changes every text, unless old keys are accepted | Required before 2^32 encryptions with AES-GCM; old keys kept to decrypt | Nothing to rotate |
| If the key leaks | Every id decoded and made up | Any id made up | Every id decrypted and made up | Nothing to leak |

## Mapping it with the library

For signing, encrypting or obfuscating, the database keeps the number and your code sees only the text: a [data type of yours](data-types/own-data-types.md) converts the value each time it crosses to the database. Its family is `EqualableType`, since the texts can only be compared for equality; its TypeScript type is `string`; its SQL data type is an integer of 8 bytes, so that every id is read without loss; and its conversions call two functions of yours, `encodeId` and `decodeId`, written in the next sections. Here a base class does the work, and each table has its own type, whose name is also the purpose given to your functions:

```typescriptreact
import { EqualableType, type DefaultTypeAdapter, type SqlDataType, type TypeAdapterValueFromDBContext, type TypeAdapterValueToDBContext } from "ts-sql-query"
import { decodeId, encodeId } from "./publicIds"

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
```

`setRequestedType('bigint')` says that the value goes to the database and comes back as a `bigint`; `next` is the conversion of the library, and a `null` goes through it untouched. `this.type` is the type name of the class whose value is converted, `'CompanyId'` or `'CustomerId'`. The columns take the type of their table, also a foreign key:

```typescriptreact
import { Table } from "ts-sql-query"

const tCompany = new class TCompany extends Table<DBConnection, 'TCompany'> {
    id = this.autogeneratedPrimaryKey('id', CompanyIdType)
    name = this.column('name', 'string')
    constructor() {
        super('company')
    }
}()

const tCustomer = new class TCustomer extends Table<DBConnection, 'TCustomer'> {
    id = this.autogeneratedPrimaryKey('id', CustomerIdType)
    firstName = this.column('first_name', 'string')
    lastName = this.column('last_name', 'string')
    companyId = this.column('company_id', CompanyIdType)
    constructor() {
        super('customer')
    }
}()
```

A query takes and returns the text, and the database receives the number:

```typescriptreact
const company = await connection
    .selectFrom(tCompany)
    .where(tCompany.id.equals(companyId))
    .select({
        id: tCompany.id,
        name: tCompany.name,
    })
    .executeSelectOne()
```

The executed query, on PostgreSQL, is:

```postgresql
select id as id, name as name 
from company 
where id = $1
```

The parameters are: `[ 1n ]`, when `companyId` is the text of the company 1. `company` is a `{ id: string, name: string }`, its `id` the text again. An insert that returns the id returns its text too:

```typescriptreact
const id = await connection
    .insertInto(tCompany)
    .values({ name: 'ACME' })
    .returningLastInsertedId()
    .executeInsert()
```

The executed query, on PostgreSQL, is:

```postgresql
insert into company (name) 
values ($1) 
returning id
```

The parameters are: `[ 'ACME' ]`. `id` is the text of the new company.

When a text is invalid, made up or made for another table, `decodeId` throws when the query is executed, while its SQL is built: the query isn't sent, and the promise rejects with the error of your function. A column can compare only with a column of its own type, `tCustomer.companyId.equals(tCompany.id)`, but TypeScript sees every text as a `string`: the purpose given to your functions is what rejects, at run time, the text of a customer used as the id of a company. The texts have no order: `orderBy` orders by the number in the database, but your code can't sort the texts expecting that order.

The conversion can also be written in the connection, or in a type adapter of a column: see [Type adapters](data-types/type-adapters.md).

### The functions for signing

`node:crypto` computes the HMAC; the signature is compared with `timingSafeEqual`, which "does not leak timing information that would allow an attacker to guess one of the values" ([Node.js](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b)):

```typescriptreact
import { createHmac, timingSafeEqual } from "node:crypto"

// 32 random bytes, kept out of the code
const key = Buffer.from(process.env.PUBLIC_ID_KEY!, 'base64')

function tagOf(purpose: string, id: string): string {
    return createHmac('sha256', key).update(purpose + ':' + id).digest().subarray(0, 16).toString('base64url')
}

export function encodeId(purpose: string, id: bigint): string {
    const text = id.toString()
    return text + '.' + tagOf(purpose, text)
}

export function decodeId(purpose: string, value: string): bigint {
    const match = /^([1-9][0-9]{0,18})\.([A-Za-z0-9_-]{22})$/.exec(value)
    if (!match || !timingSafeEqual(Buffer.from(match[2]!), Buffer.from(tagOf(purpose, match[1]!)))) {
        throw new Error('Invalid id: ' + value)
    }
    return BigInt(match[1]!)
}
```

The purpose is signed with the number, so the text of the customer 1 isn't valid as the company 1. The regular expression accepts only the shape `encodeId` writes, so the comparison always has two texts of 22 characters; a number with a leading zero is another text, whose signature isn't valid.

### The functions for encrypting

With AES-256-GCM, a random nonce of 12 bytes each time, and the purpose as associated data:

```typescriptreact
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto"

// 32 random bytes, kept out of the code
const key = Buffer.from(process.env.PUBLIC_ID_KEY!, 'base64')

export function encodeId(purpose: string, id: bigint): string {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(Buffer.from(purpose))
    const plain = Buffer.alloc(8)
    plain.writeBigInt64BE(id)
    const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
    return Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64url')
}

export function decodeId(purpose: string, value: string): bigint {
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
```

The text is the nonce, the encrypted id and the tag, in that order. `decipher.final()` throws when the tag doesn't match: "the cipher text should be discarded due to failed authentication" ([Node.js](https://nodejs.org/api/crypto.html#deciphersetauthtagbuffer-encoding)). `authTagLength` makes the decryption accept only a tag of 16 bytes.

## A public id in its own column

The public id is a column of the table, of type `uuid`, filled when the row is inserted, with a unique index in the database:

```typescriptreact
const tCompany = new class TCompany extends Table<DBConnection, 'TCompany'> {
    id = this.autogeneratedPrimaryKey('id', 'int')
    publicId = this.column('public_id', 'uuid')
    name = this.column('name', 'string')
    constructor() {
        super('company')
    }
}()
```

Your code fills it on insert, with `randomUUID()` or `randomUUIDv7()` of `node:crypto`, or the database does with a default, like `gen_random_uuid()` on PostgreSQL. A query looks the row up by it, and returns it instead of the number:

```typescriptreact
const company = await connection
    .selectFrom(tCompany)
    .where(tCompany.publicId.equals(publicId))
    .select({
        publicId: tCompany.publicId,
        name: tCompany.name,
    })
    .executeSelectOne()
```

The executed query, on PostgreSQL, is:

```postgresql
select public_id as "publicId", name as name 
from company 
where public_id = $1
```

The parameters are: `[ '0a8f9c1e-1111-4222-8333-444455556666' ]`, when that is the `publicId` of the request. The joins keep using the number, which never leaves the backend.

## Coming from version 1: `IDEncrypter`

Version 1 offered `IDEncrypter` to encrypt the ids. It isn't part of version 2, because it doesn't protect them: it is an obfuscation. It encrypts with AES-128-CTR, and the key and the counter are the two strings given to its constructor, rotated by a checksum of the id: the sum of its digits, plus the codes of the characters of the prefix when there is one. That checksum is written in clear in the text, and there are only 256 values of it, so every id with the same checksum is encrypted with the same key and counter. CTR requires that the counters be different "across all of the messages that are encrypted under the given key" ([NIST SP 800-38A § 6.5](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38a.pdf)), and when they repeat, whoever knows one pair of id and text decrypts the other ids with that checksum and makes up valid texts for them ([NIST SP 800-38D, Appendix A](https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication800-38d.pdf)). The ids 1 and 10 show it: their texts are `uftSdCUhUTBQ0111` and `uftSdCUhUTtQ010d`, the same except where the numbers differ and in the last two characters. Those are its public checksum, which needs no key, so it only detects a mistyped id.

`IDEncrypter` and `isValidEncryptedID` are still exported, deprecated, by `ts-sql-query/extras/IDEncrypter`, the path of version 1, so that you can read the ids you already published. To move to one of the options above:

1. Choose the new format, and write `encodeId` and `decodeId` for it.
2. For a transition period, accept both formats when a text comes in, and write only the new one. A text of `IDEncrypter` is 16 characters long after its prefix:

    ```typescriptreact
    import { IDEncrypter, isValidEncryptedID } from "ts-sql-query/extras/IDEncrypter"

    // The two strings the application gave to IDEncrypter in version 1
    const oldEncrypter = new IDEncrypter(process.env.OLD_ID_PASSWORD!, process.env.OLD_ID_IV!)

    function decodeIdDuringTransition(purpose: string, prefix: string, value: string): bigint {
        // A text of version 1 is 16 characters long after its prefix; a new one, 48
        if (value.length === prefix.length + 16 && isValidEncryptedID(value, prefix)) {
            return oldEncrypter.decrypt(value, prefix)
        }
        return decodeId(purpose, value)
    }
    ```

    The data type calls it in `transformValueToDB` instead of `decodeId`, with the prefix the table used in version 1 (`''` without one), and keeps `encodeId` in `transformValueFromDB`: every id your application shows from then on has the new format. Give the new format a length that no old text has: 48 characters with AES-GCM. A signed text has from 24 to 42 characters, so it can have the length of an old one: tell them apart by the dot instead, which a text of `IDEncrypter` doesn't have after its prefix.

3. At the end of the period, stop accepting the old format. While it is accepted, anyone can still make up old texts, so the permission checks matter as much as ever.
