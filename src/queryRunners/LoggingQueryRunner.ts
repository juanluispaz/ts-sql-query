import type { QueryRunner, QueryType } from './QueryRunner.js'
import type { QueryContext } from './QueryContext.js'
import { InterceptorQueryRunner } from './InterceptorQueryRunner.js'
import { TsSqlProcessingError } from '../errors/TsSqlError.js'
import { isObjectLike } from '../objects/plainObjects.js'

/**
 * The functions of a QueryLogger, as methods: a property of QueryLogger takes its type from here, so a function that
 * declares its params `any[]` (as a logger of version 1 does) is accepted, as by a method, and the property can still
 * be undefined
 */
interface QueryLoggerFunctions {
    onQuery(queryType: QueryType, query: string, params: readonly unknown[], timestamps: { startedAt: bigint }, context: QueryContext): void
    onQueryResult(
        queryType: QueryType,
        query: string,
        params: readonly unknown[],
        result: unknown,
        timestamps: { startedAt: bigint; endedAt: bigint },
        context: QueryContext,
    ): void
    onQueryError(
        queryType: QueryType,
        query: string,
        params: readonly unknown[],
        error: unknown,
        timestamps: { startedAt: bigint; endedAt: bigint },
        context: QueryContext,
    ): void
}

/**
 * The functions a LoggingQueryRunner calls around each query, each one optional. The timestamps are in nanoseconds,
 * from an arbitrary origin: what matters is the difference between the two. Each function receives the context of the
 * query last.
 */
export interface QueryLogger {
    /** Called before the query runs, with the instant it begins */
    onQuery?: QueryLoggerFunctions['onQuery'] | undefined
    /** Called when the query ends, with its result and the instants it began and ended */
    onQueryResult?: QueryLoggerFunctions['onQueryResult'] | undefined
    /** Called when the query fails, with its error and the instants it began and ended */
    onQueryError?: QueryLoggerFunctions['onQueryError'] | undefined
}

/** The current instant in nanoseconds, from an arbitrary origin */
function now(): bigint {
    if (typeof process !== 'undefined') {
        return process.hrtime.bigint()
    } else {
        return BigInt(Math.floor(performance.now() * 1000 * 1000))
    }
}

/**
 * A query runner that wraps another and logs each query, with the instant it began and, when it ends, the instant it
 * ended. Each query goes to logQuery before it runs, and to logQueryResult or logQueryError when it ends; by default
 * they call the functions of the logger given to the constructor. A class that extends it overrides them to log by
 * itself (to a tracer, a metrics system), and is created without a logger. An InterceptorQueryRunner whose payload is
 * the instant the query began.
 */
export class LoggingQueryRunner<T extends QueryRunner> extends InterceptorQueryRunner<bigint, T> {
    /** The functions logQuery, logQueryResult and logQueryError call by default; without one, nothing is called */
    readonly logger: QueryLogger

    /** A query runner that logs with the functions of the logger */
    constructor(logger: QueryLogger, queryRunner: T)
    /** A query runner whose logQuery, logQueryResult and logQueryError a subclass overrides */
    constructor(queryRunner: T)
    constructor(...args: [logger: QueryLogger, queryRunner: T] | [queryRunner: T]) {
        // Decided by the value: a subclass that forwards its arguments can give an undefined logger after the query runner
        const first = args[0]
        if (isQueryRunnerArgument(first)) {
            super(first)
            this.logger = noLogger
        } else {
            const queryRunner = args[1]
            if (queryRunner === undefined) {
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_CONFIGURATION', name: 'queryRunner', value: queryRunner },
                    'LoggingQueryRunner requires the query runner it wraps, after the logger',
                )
            }
            if (!isObjectLike(first)) {
                throw new TsSqlProcessingError(
                    { reason: 'INVALID_CONFIGURATION', name: 'logger', value: first },
                    'LoggingQueryRunner requires a logger, an object with the functions that log, before the query runner',
                )
            }
            super(queryRunner)
            this.logger = first
        }
    }

    onQuery(queryType: QueryType, query: string, params: readonly unknown[], context: QueryContext): bigint {
        const startedAt = now()
        this.logQuery(queryType, query, params, { startedAt }, context)
        return startedAt
    }
    onQueryResult(queryType: QueryType, query: string, params: readonly unknown[], result: unknown, startedAt: bigint, context: QueryContext): void {
        this.logQueryResult(queryType, query, params, result, { startedAt, endedAt: now() }, context)
    }
    onQueryError(queryType: QueryType, query: string, params: readonly unknown[], error: unknown, startedAt: bigint, context: QueryContext): void {
        this.logQueryError(queryType, query, params, error, { startedAt, endedAt: now() }, context)
    }

    /** Logs a query before it runs; by default with onQuery of the logger */
    protected logQuery(queryType: QueryType, query: string, params: readonly unknown[], timestamps: { startedAt: bigint }, context: QueryContext): void {
        this.logger.onQuery?.(queryType, query, params, timestamps, context)
    }
    /** Logs a query that ended, with its result; by default with onQueryResult of the logger */
    protected logQueryResult(
        queryType: QueryType,
        query: string,
        params: readonly unknown[],
        result: unknown,
        timestamps: { startedAt: bigint; endedAt: bigint },
        context: QueryContext,
    ): void {
        this.logger.onQueryResult?.(queryType, query, params, result, timestamps, context)
    }
    /** Logs a query that failed, with its error; by default with onQueryError of the logger */
    protected logQueryError(
        queryType: QueryType,
        query: string,
        params: readonly unknown[],
        error: unknown,
        timestamps: { startedAt: bigint; endedAt: bigint },
        context: QueryContext,
    ): void {
        // Called as a method of the logger: a logger that is an instance of a class keeps its this
        this.logger.onQueryError?.(queryType, query, params, error, timestamps, context)
    }
}

/** Whether the first argument of the constructor is the query runner, and not a logger, which has no executeQuery */
function isQueryRunnerArgument<T extends QueryRunner>(value: QueryLogger | T): value is T {
    return isObjectLike(value) && 'executeQuery' in value && typeof value.executeQuery === 'function'
}

/** The logger of a LoggingQueryRunner created without one: it calls nothing */
const noLogger: QueryLogger = {}
