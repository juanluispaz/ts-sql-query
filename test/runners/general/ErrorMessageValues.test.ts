// The message of an error repeats the value it is about, cut to its first 100 characters followed by `…` and the
// length of the whole value: a text as it is, an object or an array as its JSON. The stack of an error writes an
// attached value that isn't an Error the same way. Building a message never throws, whatever the value. Over a
// MockQueryRunner: the error happens before the query is sent.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { MockQueryRunner, QueryExecutionSource, Table, TsSqlError, TsSqlProcessingError, TsSqlQueryExecutionError } from '#ts-sql-query'

class DBConnection extends PostgreSqlConnection<'DBConnection'> {}

const tThing = new (class TThing extends Table<DBConnection, 'TThing'> {
    id = this.column('id', 'int')
    name = this.column('name', 'string')
    constructor() {
        super('thing')
    }
})()

function connection(): DBConnection {
    return new DBConnection(new MockQueryRunner(() => []))
}

async function messageOf(run: () => Promise<unknown>): Promise<string | undefined> {
    try {
        await run()
        return undefined
    } catch (e) {
        return e instanceof TsSqlError ? e.message : undefined
    }
}

// A value of the request that isn't what its type says, as JSON.parse or a framework hands it
function valueFromTheRequest(value: unknown): number {
    const request = { id: 0 }
    Reflect.set(request, 'id', value)
    return request.id
}

function messageOfAnIntValue(value: unknown): Promise<string | undefined> {
    const conn = connection()
    const idFromTheRequest = valueFromTheRequest(value)
    return messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
}

function additionalErrorInTheStack(additional: unknown): string {
    const error = new TsSqlQueryExecutionError(new QueryExecutionSource('The source'), { reason: 'UNSUPPORTED_QUERY' }, 'The query')
    error.attachAdditionalError(additional, 'test')
    const stack = error.stack ?? ''
    return stack.slice(stack.indexOf('Additional error: '))
}

describe('ErrorMessageValues', () => {
    test('a-long-text-is-cut-in-the-message', async () => {
        const conn = connection()
        const idFromTheRequest: number = JSON.parse(JSON.stringify('1'.repeat(150) + ' or 1=1'))
        const message = await messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: ' + '1'.repeat(100) + '… (157 characters)')
    })

    test('a-short-text-is-written-as-it-is', async () => {
        const conn = connection()
        const idFromTheRequest: number = JSON.parse('"1 or 1=1"')
        const message = await messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: 1 or 1=1')
    })

    test('an-object-is-written-as-its-json', async () => {
        const conn = connection()
        const nameFromTheRequest: string = JSON.parse('{"a":1}')
        const message = await messageOf(() =>
            conn.selectFrom(tThing).where(tThing.name.equals(nameFromTheRequest)).select({ id: tThing.id }).executeSelectMany(),
        )
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid string value to send to the db: {"a":1}')
    })

    test('a-long-object-is-written-as-its-json-cut', async () => {
        const conn = connection()
        const nameFromTheRequest: string = JSON.parse(JSON.stringify({ text: 'x'.repeat(200) }))
        const message = await messageOf(() =>
            conn.selectFrom(tThing).where(tThing.name.equals(nameFromTheRequest)).select({ id: tThing.id }).executeSelectMany(),
        )
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid string value to send to the db: {"text":"' + 'x'.repeat(91) + '… (211 characters)')
    })

    test('a-long-array-is-written-as-its-json-cut', async () => {
        const conn = connection()
        const idFromTheRequest: number = JSON.parse(JSON.stringify(Array.from({ length: 60 }, (_, i) => i)))
        const message = await messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
        const json = JSON.stringify(Array.from({ length: 60 }, (_, i) => i))
        expect(message).toBe(
            'INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: ' + json.slice(0, 100) + '… (' + json.length + ' characters)',
        )
    })

    test('a-long-value-of-a-dynamic-filter-is-cut-in-the-message', async () => {
        const conn = connection()
        const filterFromTheRequest = JSON.parse(JSON.stringify({ name: 'y'.repeat(120) }))
        const message = await messageOf(() =>
            conn
                .selectFrom(tThing)
                .where(conn.dynamicConditionFor({ name: tThing.name }).withValues(filterFromTheRequest))
                .select({ id: tThing.id })
                .executeSelectMany(),
        )
        expect(message).toBe(
            'DYNAMIC_CONDITION_INVALID_FILTER: Invalid dynamic filter condition received for the column "name"; an object is expected. Received value: ' +
                'y'.repeat(100) +
                '… (120 characters)',
        )
    })

    test('a-text-of-characters-outside-the-basic-plane-is-cut-between-characters', async () => {
        const conn = connection()
        const idFromTheRequest: number = JSON.parse(JSON.stringify('a' + '😀'.repeat(150)))
        const message = await messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: a' + '😀'.repeat(99) + '… (151 characters)')
    })

    test('a-text-of-100-characters-outside-the-basic-plane-is-not-cut', async () => {
        const conn = connection()
        const idFromTheRequest: number = JSON.parse(JSON.stringify('😀'.repeat(100)))
        const message = await messageOf(() => conn.selectFrom(tThing).where(tThing.id.equals(idFromTheRequest)).select({ id: tThing.id }).executeSelectMany())
        expect(message).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: ' + '😀'.repeat(100))
    })

    test('an-object-whose-to-string-throws-is-written-by-the-name-of-its-class', async () => {
        class Hostile {
            toString(): string {
                throw new Error('toString')
            }
        }
        expect(await messageOfAnIntValue(new Hostile())).toBe(
            'INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: an object of the class Hostile',
        )
    })

    test('an-object-whose-getter-and-to-string-throw-is-written-by-the-name-of-its-class', async () => {
        const hostile = {
            get field(): string {
                throw new Error('getter')
            },
            toString(): string {
                throw new Error('toString')
            },
        }
        expect(await messageOfAnIntValue(hostile)).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: an object of the class Object')
    })

    test('a-proxy-whose-traps-throw-is-written-as-an-object-in-the-stack', () => {
        const hostile = new Proxy(
            {},
            {
                get(): never {
                    throw new Error('get')
                },
                getPrototypeOf(): never {
                    throw new Error('getPrototypeOf')
                },
                ownKeys(): never {
                    throw new Error('ownKeys')
                },
            },
        )
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: an object')
    })

    test('a-revoked-proxy-is-written-as-an-object-in-the-stack', () => {
        const { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        expect(additionalErrorInTheStack(proxy)).toBe('Additional error: an object')
    })

    test('an-attached-value-that-is-not-an-error-is-cut-in-the-stack', () => {
        const error = new TsSqlQueryExecutionError(new QueryExecutionSource('The source'), { reason: 'UNSUPPORTED_QUERY' }, 'The query')
        error.attachAdditionalError({ detail: 'z'.repeat(200) }, 'test')
        const stack = error.stack ?? ''
        expect(stack.slice(stack.indexOf('Additional error: '))).toBe('Additional error: {"detail":"' + 'z'.repeat(89) + '… (213 characters)')
    })

    test('a-function-whose-name-is-not-a-text-is-written-as-anonymous', async () => {
        const hostile = function (): void {}
        Object.defineProperty(hostile, 'name', { value: { a: 1 } })
        expect(await messageOfAnIntValue(hostile)).toBe('INVALID_VALUE_TO_SEND_TO_DATABASE: Invalid int value to send to the db: function (anonymous)')
    })

    test('an-error-whose-stack-is-not-a-text-is-written-by-its-to-string-in-the-stack', () => {
        const hostile = new Error('The cause')
        Object.defineProperty(hostile, 'stack', { value: { a: 1 } })
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: Error: The cause')
    })

    test('an-error-whose-stack-and-message-are-not-texts-writes-its-message-as-a-value-in-the-stack', () => {
        const hostile = new Error('The cause')
        Object.defineProperty(hostile, 'stack', { value: { a: 1 } })
        Object.defineProperty(hostile, 'message', { value: { b: 2 } })
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: Error: {"b":2}')
    })

    test('an-error-whose-stack-and-name-are-not-texts-writes-its-name-as-a-value-in-the-stack', () => {
        const hostile = new Error('The cause')
        Object.defineProperty(hostile, 'stack', { value: { a: 1 } })
        Object.defineProperty(hostile, 'name', { value: { c: 3 } })
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: {"c":3}: The cause')
    })

    test('an-error-whose-stack-is-not-a-text-and-message-is-undefined-is-written-by-its-name-in-the-stack', () => {
        const hostile = new Error('The cause')
        Object.defineProperty(hostile, 'stack', { value: { a: 1 } })
        Object.defineProperty(hostile, 'message', { value: undefined })
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: Error')
    })

    test('an-error-without-stack-is-written-by-its-to-string-in-the-stack', () => {
        const hostile = new Error('The cause')
        Object.defineProperty(hostile, 'stack', { value: undefined })
        expect(additionalErrorInTheStack(hostile)).toBe('Additional error: Error: The cause')
    })

    test('an-error-of-a-revoked-proxy-is-built-with-the-reason-only', () => {
        const { proxy, revoke } = Proxy.revocable({}, {})
        revoke()
        expect(new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, proxy).message).toBe('UNSUPPORTED_QUERY')
    })

    test('an-error-of-an-error-whose-message-throws-is-built-with-the-reason-only', () => {
        const cause = new Error('The cause')
        Object.defineProperty(cause, 'message', {
            get(): never {
                throw new Error('message')
            },
        })
        expect(new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, cause).message).toBe('UNSUPPORTED_QUERY')
    })

    test('an-error-of-an-error-whose-message-is-not-a-text-writes-it-as-a-value', () => {
        const cause = new Error('The cause')
        Object.defineProperty(cause, 'message', { value: { a: 1 } })
        expect(new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, cause).message).toBe('UNSUPPORTED_QUERY: {"a":1}')
    })

    test('a-cause-given-after-a-message-that-is-not-a-text-is-kept', () => {
        // Only from JavaScript: the types ask for a text before a cause
        const message = { a: 1 } as unknown as string
        const cause = new Error('The cause')
        const processing = new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, message, cause)
        expect(processing.cause).toBe(cause)
        expect(processing.message).toBe('UNSUPPORTED_QUERY')
        const execution = new TsSqlQueryExecutionError(new QueryExecutionSource('The source'), { reason: 'UNSUPPORTED_QUERY' }, message, cause)
        expect(execution.cause).toBe(cause)
        expect(execution.message).toBe('UNSUPPORTED_QUERY')
        // Without a cause, the value is the cause, as before
        expect(new TsSqlProcessingError({ reason: 'UNSUPPORTED_QUERY' }, cause).cause).toBe(cause)
    })
})
