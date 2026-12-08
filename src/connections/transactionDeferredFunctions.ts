import { TsSqlQueryExecutionError, type QueryExecutionSource } from '../errors/TsSqlError.js'
import { isObjectLike } from '../objects/plainObjects.js'

export function isPromise(value: unknown): value is PromiseLike<unknown> {
    return isObjectLike(value) && 'then' in value && typeof value.then === 'function'
}

export function callDeferredFunctions<T>(
    name: 'before next commit' | 'after next commit' | 'after next rollback',
    fns: Array<() => void | Promise<void>> | null | undefined,
    result: T,
    source: QueryExecutionSource,
): T | Promise<T> {
    return internalCallDeferredFunctions(false, name, fns, result, source, false, undefined, undefined)
}

export function callDeferredFunctionsStoppingOnError<T>(
    name: 'before next commit' | 'after next commit' | 'after next rollback',
    fns: Array<() => void | Promise<void>> | null | false | undefined,
    result: T,
    source: QueryExecutionSource,
): T | Promise<T> {
    return internalCallDeferredFunctions(true, name, fns, result, source, false, undefined, undefined)
}

/**
 * `callDeferredFunctions` after an error: with the error to throw, it never gives a result; it throws or rejects with
 * that error, or with the error of one of the functions
 */
export function callDeferredFunctionsThenThrow(
    name: 'before next commit' | 'after next commit' | 'after next rollback',
    fns: Array<() => void | Promise<void>> | null | undefined,
    source: QueryExecutionSource,
    transactionError: unknown,
    throwError: unknown,
): Promise<never> {
    const pending = internalCallDeferredFunctions(false, name, fns, undefined, source, true, transactionError, throwError)
    if (pending === undefined) {
        return rethrow(throwError)
    }
    return pending.then(() => rethrow(throwError))
}

function internalCallDeferredFunctions<T>(
    stopOnFirstError: boolean,
    name: 'before next commit' | 'after next commit' | 'after next rollback',
    fns: Array<() => void | Promise<void>> | null | false | undefined,
    result: T,
    source: QueryExecutionSource,
    afterTransactionError: boolean,
    transactionError: unknown,
    throwError: unknown,
): T | Promise<T> {
    if (!fns) {
        if (afterTransactionError) {
            rethrow(throwError)
        }
        return result
    }

    let promise: Promise<void> | undefined
    const errorContainer: ErrorContainer = {
        // An error of the application has no place for more errors: a function that fails
        // becomes the error, with that one as its transactionError
        error: throwError instanceof TsSqlQueryExecutionError ? throwError : undefined,
        name,
        source,
        afterTransactionError,
        transactionError,
    }
    for (let i = 0, length = fns.length; i < length; i++) {
        const fn = fns[i]!
        if (!promise) {
            try {
                const fnResult = fn()
                if (isPromise(fnResult)) {
                    // Kept as the promise awaited at the end: a rejection of a discarded one would be unhandled
                    promise = fnResult.then(undefined, rethrowAsDeferredError.bind(undefined, fn, i, errorContainer))
                }
            } catch (e) {
                collectError(errorContainer, deferredError(errorContainer, fn, i, e))
                if (stopOnFirstError) {
                    // The functions after the one that failed are not executed, as when it fails asynchronously
                    break
                }
            }
        } else {
            promise = promise.then(
                callDeferredFunctionAsThen.bind(undefined, fn, i, errorContainer, true),
                stopOnFirstError ? undefined : callDeferredFunctionAsThen.bind(undefined, fn, i, errorContainer, false),
            )
        }
    }
    if (promise) {
        // Not then(onFulfilled, onRejected): SynchronousPromise also calls onRejected with what onFulfilled throws
        return promise
            .then(undefined, (e: unknown) => {
                throw collectError(errorContainer, asDeferredError(errorContainer, e))
            })
            .then(() => {
                if (errorContainer.error) {
                    throw errorContainer.error
                }
                if (afterTransactionError) {
                    rethrow(throwError)
                }
                return result
            })
    }
    if (errorContainer.error) {
        throw errorContainer.error
    }
    if (throwError) {
        rethrow(throwError)
    }
    return result
}

function rethrow(error: unknown): never {
    throw error
}

function callDeferredFunctionAsThen(
    fn: () => void | Promise<void>,
    index: number,
    errorContainer: ErrorContainer,
    isThen: boolean,
    executionError: void | Error,
): void | Promise<void> {
    if (!isThen && executionError) {
        collectError(errorContainer, asDeferredError(errorContainer, executionError))
    }

    try {
        const fnResult = fn()
        if (isPromise(fnResult)) {
            // Returned so the enclosing chain awaits it and receives its rejection
            return fnResult.then(undefined, rethrowAsDeferredError.bind(undefined, fn, index, errorContainer))
        }
    } catch (e) {
        collectError(errorContainer, deferredError(errorContainer, fn, index, e))
    }
}

function isDeferredError(e: unknown): e is TsSqlQueryExecutionError {
    return e instanceof TsSqlQueryExecutionError && e.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION'
}

function deferredError(errorContainer: ErrorContainer, fn: () => void | Promise<void>, index: number, cause: unknown): TsSqlQueryExecutionError {
    const err = new TsSqlQueryExecutionError(
        errorContainer.source,
        { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn, index, deferredType: errorContainer.name },
        cause,
    ).attachTransactionSource(errorContainer.source)
    if (errorContainer.afterTransactionError) {
        // Also a falsy one: what the transaction was rejected with, whatever it is
        err.attachTransactionError(errorContainer.transactionError)
    }
    return err
}

function asDeferredError(errorContainer: ErrorContainer, e: unknown): TsSqlQueryExecutionError {
    if (isDeferredError(e)) {
        return e
    }
    // Not expected: the rejection of a deferred function is already transformed
    return deferredError(errorContainer, noDeferredFunction, -1, e)
}

function noDeferredFunction(): undefined {
    return undefined
}

function rethrowAsDeferredError(fn: () => void | Promise<void>, index: number, errorContainer: ErrorContainer, e: unknown): never {
    if (isDeferredError(e)) {
        throw e
    }
    throw deferredError(errorContainer, fn, index, e)
}

/** Collects the error in the container: the first one, or an additional error of it. Gives the first one */
function collectError(errorContainer: ErrorContainer, err: TsSqlQueryExecutionError): TsSqlQueryExecutionError {
    const first = errorContainer.error
    if (first) {
        first.attachAdditionalError(err, errorContainer.name)
        return first
    }
    errorContainer.error = err
    return err
}

interface ErrorContainer {
    error: TsSqlQueryExecutionError | undefined
    readonly name: 'before next commit' | 'after next commit' | 'after next rollback'
    readonly source: QueryExecutionSource
    readonly afterTransactionError: boolean
    readonly transactionError: unknown
}
