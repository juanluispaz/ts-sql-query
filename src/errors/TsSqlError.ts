import type { TsSqlErrorReason } from './TsSqlErrorReason.js'
import { valueForMessage } from './valueForMessage.js'

/**
 * Base class of all errors returned by ts-sql-query.
 */
export class TsSqlError extends Error {
    /** Identifies the error category and provides additional details about what went wrong. */
    declare errorReason: TsSqlErrorReason

    constructor(errorReason: TsSqlErrorReason, message: string)
    constructor(errorReason: TsSqlErrorReason, message: string, cause: unknown)
    constructor(errorReason: TsSqlErrorReason, messageOrCause: unknown)
    constructor(errorReason: TsSqlErrorReason, message: unknown, cause?: unknown) {
        const errorCause = cause !== undefined ? cause : typeof message === 'string' ? undefined : message
        super(messageOfError(errorReason, message), { cause: errorCause })

        this.name = 'TsSqlError'

        defineHiddenProperty(this, 'errorReason', errorReason)
    }
}

/**
 * Error thrown during the execution of a query.
 *
 * Note: This error always wraps any TsSqlProcessingError
 */
export class TsSqlQueryExecutionError extends TsSqlError {
    /** Captures where the failing query execution was requested. */
    declare source: QueryExecutionSource
    /** Captures where the surrounding transaction was started, when available. */
    declare transactionSource?: QueryExecutionSource
    /** Error thrown while attempting to rollback after the main execution error. */
    declare rollbackError?: unknown
    /** Error thrown by the transaction handling itself. */
    declare transactionError?: unknown
    /** Additional errors produced by related handlers during error processing. */
    declare additionalErrors?: Array<unknown>

    constructor(source: QueryExecutionSource, errorReason: TsSqlErrorReason, message: string)
    constructor(source: QueryExecutionSource, errorReason: TsSqlErrorReason, message: string, cause: unknown)
    constructor(source: QueryExecutionSource, errorReason: TsSqlErrorReason, messageOrCause: unknown)
    constructor(source: QueryExecutionSource, errorReason: TsSqlErrorReason, message: unknown, cause?: unknown) {
        // A cause comes only after a message (the overloads); without a string, the message is the cause
        if (typeof message === 'string') {
            super(errorReason, message, cause)
        } else {
            super(errorReason, message)
            keepGivenCause(this, cause)
        }

        defineHiddenProperty(this, 'source', source)
        this.stack = this.stack + '\nSource: ' + source.stack

        this.name = 'TsSqlQueryExecutionError'
    }

    /**
     * Adds where the transaction of the query began, in `transactionSource` and in the stack; the first one given stays
     */
    attachTransactionSource(source: QueryExecutionSource): this {
        if (this.transactionSource) {
            // The error is on its way out of the transaction where it was first seen
            return this
        }
        defineHiddenProperty(this, 'transactionSource', source)
        this.stack = this.stack + '\nTransaction source: ' + source.stack
        return this
    }

    /** Adds the error of a rollback that failed after this error, in `rollbackError` and in the stack */
    attachRollbackError(error: unknown): this {
        defineHiddenProperty(this, 'rollbackError', error)
        this.stack = this.stack + '\nRollback error: ' + stackOrValueOf(error)
        return this
    }

    /** Adds the error that ended the transaction, in `transactionError` and in the stack */
    attachTransactionError(error: unknown): this {
        defineHiddenProperty(this, 'transactionError', error)
        this.stack = this.stack + '\nTransaction error: ' + stackOrValueOf(error)
        return this
    }

    /** Adds another error that happened while this one was handled, to `additionalErrors` and to the stack */
    attachAdditionalError(additional: unknown, name: string): this {
        let additionalErrors: Array<unknown> | undefined = this.additionalErrors
        if (!additionalErrors) {
            additionalErrors = []
            defineHiddenProperty(this, 'additionalErrors', additionalErrors)
        }
        additionalErrors.push(additional)
        this.stack =
            this.stack +
            '\n-------------------------------------------------------------\n' +
            'An additional error happened during the ' +
            name +
            ' processing in another handler.\n' +
            'Additional error: ' +
            stackOrValueOf(additional)
        return this
    }
}

/**
 * Collect information where the query was requested to be executed (the causality chain).
 *
 * Note: This is not used as an error, only as a marker to collect the call stack.
 */
export class QueryExecutionSource extends Error {
    constructor(message: string) {
        super(message)
        // Don't read `stack` here: the engine would format it on every execution (src/queryBuilders/README.md)
        this.name = 'QueryExecutionSource'
    }
}

/**
 * Error thrown by ts-sql-query in different places.
 *
 * Note: This error is always wrapped by TsSqlQueryExecutionError when the query is requested to be executed.
 */
export class TsSqlProcessingError extends TsSqlError {
    constructor(errorReason: TsSqlErrorReason, message: string)
    constructor(errorReason: TsSqlErrorReason, message: string, cause: unknown)
    constructor(errorReason: TsSqlErrorReason, messageOrCause: unknown)
    constructor(errorReason: TsSqlErrorReason, message: unknown, cause?: unknown) {
        // A cause comes only after a message (the overloads); without a string, the message is the cause
        if (typeof message === 'string') {
            super(errorReason, message, cause)
        } else {
            super(errorReason, message)
            keepGivenCause(this, cause)
        }
        this.name = 'TsSqlProcessingError'
    }
}

/** A cause given after a message that isn't a text (only from JavaScript) is the cause, as with a text */
function keepGivenCause(error: Error, cause: unknown): void {
    if (cause !== undefined) {
        defineHiddenProperty(error, 'cause', cause)
    }
}

/** Sets a property that isn't enumerable, so it isn't shown when the error is logged or serialised */
function defineHiddenProperty(target: object, name: string, value: unknown): void {
    Object.defineProperty(target, name, {
        value,
        writable: true,
        enumerable: false,
        configurable: true,
    })
}

/** The message of a TsSqlError, which never throws, not even with a revoked proxy or a message that isn't a text */
function messageOfError(errorReason: TsSqlErrorReason, message: unknown): string {
    if (typeof message === 'string') {
        return errorReason.reason + ': ' + message
    }
    try {
        if (message instanceof Error) {
            const text: unknown = message.message
            const textForMessage = typeof text === 'string' ? text : valueForMessage(text)
            if (message instanceof TsSqlError && message.errorReason.reason === errorReason.reason) {
                // Wrapping an error of the library: its message already starts with the reason
                return textForMessage
            }
            return errorReason.reason + ': ' + textForMessage
        }
    } catch {
        // instanceof reads the prototype and message can be a getter, which a proxy or the error can make throw
    }
    return errorReason.reason
}

/** The stack of an Error, else the value as a message writes it; never throws, not even with a revoked proxy */
function stackOrValueOf(error: unknown): string {
    try {
        if (error instanceof Error) {
            const stack: unknown = error.stack
            if (typeof stack === 'string') {
                return stack
            }
            // Written as Error.prototype.toString does, which would write a name or a message that isn't a text
            // with String(), as [object Object]
            const name: unknown = error.name
            const message: unknown = error.message
            const nameText = name === undefined ? 'Error' : valueForMessage(name)
            const messageText = message === undefined ? '' : valueForMessage(message)
            return nameText === '' ? messageText : messageText === '' ? nameText : nameText + ': ' + messageText
        }
    } catch {
        // instanceof reads the prototype and stack can be a getter, which a proxy or the error can make throw
    }
    return valueForMessage(error)
}
