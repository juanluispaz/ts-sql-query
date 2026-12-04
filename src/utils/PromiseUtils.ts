import { TsSqlQueryExecutionError, QueryExecutionSource } from '../TsSqlError.js'

export function isPromise(value: any): value is Promise<unknown> {
    return value && (typeof value === 'object') && (typeof value.then === 'function')
}

export function callDeferredFunctions<T>(name: 'before next commit' | 'after next commit' | 'after next rollback', fns: Array<() => void | Promise<void>> | null | undefined, result: T, source: QueryExecutionSource, transactionError?: Error, throwError?: unknown) : T | Promise<T> {
    return internalCallDeferredFunctions(false, name, fns, result, source, transactionError, throwError)
}

export function callDeferredFunctionsStoppingOnError<T>(name: 'before next commit' | 'after next commit' | 'after next rollback', fns: Array<() => void | Promise<void>> | null | undefined, result: T, source: QueryExecutionSource, transactionError?: Error, throwError?: unknown) : T | Promise<T> {
    return internalCallDeferredFunctions(true, name, fns, result, source, transactionError, throwError)
}

function internalCallDeferredFunctions<T>(stopOnFirstError: boolean, name: 'before next commit' | 'after next commit' | 'after next rollback', fns: Array<() => void | Promise<void>> | null | undefined, result: T, source: QueryExecutionSource, transactionError?: Error, throwError?: unknown) : T | Promise<T> {
    if (!fns) {
        if (throwError) {
            throw throwError
        }
        return result
    }

    let promise: Promise<void> | undefined
    // A container is required to allow other functions to modify the value
    const errorContainer: ErrorContainer = { 
        // An error of the application has no place for more errors: a function that fails
        // becomes the error, with that one as its transactionError
        error: throwError instanceof TsSqlQueryExecutionError ? throwError : undefined,
        name,
        source,
        transactionError
    }
    for (let i = 0, length = fns.length; i < length; i++) {
        const fn = fns[i]!
        if (!promise) {
            try {
                const fnResult = fn()
                if (isPromise(fnResult)) {
                    // Assign the transformed promise back so it is the one awaited at the tail below.
                    // A bare `fnResult.catch(...)` whose result is discarded re-throws into a detached
                    // promise nobody awaits, producing an unhandled rejection.
                    promise = fnResult.catch( (e) => {
                        if (e instanceof TsSqlQueryExecutionError && e.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION') {
                            throw e
                        } else {
                            const err = new TsSqlQueryExecutionError(source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn: fn, index: i, deferredType: name }, e).attachTransactionSource(source)
                            if (transactionError) {
                                err.attachTransactionError(transactionError)
                            }
                            throw err
                        }
                    })
                }
            } catch (e) {
                const err = new TsSqlQueryExecutionError(source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn: fns[i]!, index: i, deferredType: name }, e).attachTransactionSource(source)
                if (transactionError) {
                    err.attachTransactionError(transactionError)
                }
                if (errorContainer.error) {
                    errorContainer.error.attachAdditionalError(err, name)
                } else {
                    errorContainer.error = err
                }
                if (stopOnFirstError) {
                    // The functions after the one that failed are not executed, as when it fails asynchronously
                    break
                }
            }
        } else {
            const fn = fns[i]!
            promise = promise.then(callDeferredFunctionAsThen.bind(undefined, fn, i, errorContainer, true), stopOnFirstError ? undefined : callDeferredFunctionAsThen.bind(undefined, fn, i, errorContainer, false))
        }
    }
    if (promise) {
        return promise.then(() => {
            if (errorContainer.error) {
                throw errorContainer.error
            }
            if (throwError) {
                throw throwError
            }
            return result
        }, (e) => {
            if (!(e instanceof TsSqlQueryExecutionError && e.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION')) {
                // This should not happen, the promise already transformed the error
                const err = new TsSqlQueryExecutionError(source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn: () => undefined, index: -1, deferredType: errorContainer.name }, e).attachTransactionSource(source)
                if (transactionError) {
                    err.attachTransactionError(transactionError)
                }
                e = err
            }

            if (errorContainer.error) {
                errorContainer.error.attachAdditionalError(e, name)
            } else {
                errorContainer.error = e
            }
            throw errorContainer.error
        })
    }
    if (errorContainer.error) {
        throw errorContainer.error
    }
    if (throwError) {
        throw throwError
    }
    return result
}

function callDeferredFunctionAsThen(fn: () => void | Promise<void>, index: number, errorContainer: ErrorContainer, isThen: boolean, executionError: void | Error): void | Promise<void> {
    if (!isThen && executionError) {
        let err: TsSqlQueryExecutionError
        if (!(executionError instanceof TsSqlQueryExecutionError && executionError.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION')) {
            // This should not happen, the promise already transformed the error
            err = new TsSqlQueryExecutionError(errorContainer.source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn: () => undefined, index: -1, deferredType: errorContainer.name }, executionError).attachTransactionSource(errorContainer.source)
            if (errorContainer.transactionError) {
                err.attachTransactionError(errorContainer.transactionError)
            }
        } else {
            err = executionError
        }

        if (errorContainer.error) {
            errorContainer.error.attachAdditionalError(err, errorContainer.name)
        } else {
            errorContainer.error = err
        }
    }
    
    try {
        const fnResult = fn()
        if (isPromise(fnResult)) {
            // Return the transformed promise so the enclosing `.then` chain awaits it: the
            // deferred hook's rejection then flows into the chain (collected by the next
            // handler or surfaced at the tail) instead of being discarded — which both
            // swallowed the error from the caller and leaked it as an unhandled rejection.
            return fnResult.catch( (e) => {
                if (e instanceof TsSqlQueryExecutionError && e.errorReason.reason === 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION') {
                    throw e
                } else {
                    const err = new TsSqlQueryExecutionError(errorContainer.source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn, index, deferredType: errorContainer.name }, e).attachTransactionSource(errorContainer.source)
                    if (errorContainer.transactionError) {
                        err.attachTransactionError(errorContainer.transactionError)
                    }
                    throw err
                }
            })
        }
    } catch (e) {
        const err = new TsSqlQueryExecutionError(errorContainer.source, { reason: 'ERROR_EXECUTING_DEFERRED_IN_TRANSACTION', fn, index, deferredType: errorContainer.name }, e).attachTransactionSource(errorContainer.source)
        if (errorContainer.transactionError) {
            err.attachTransactionError(errorContainer.transactionError)
        }
        if (errorContainer.error) {
            errorContainer.error.attachAdditionalError(err, errorContainer.name)
        } else {
            errorContainer.error = err
        }
    }
}

interface ErrorContainer {
    error: TsSqlQueryExecutionError | undefined
    readonly name: 'before next commit' | 'after next commit' | 'after next rollback'
    readonly source: QueryExecutionSource
    readonly transactionError?: Error | undefined
}