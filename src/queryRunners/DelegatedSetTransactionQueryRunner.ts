import { ManagedTransactionQueryRunner, nothing } from './ManagedTransactionQueryRunner.js'
import type { QueryContext } from './QueryContext.js'
import type { BeginTransactionOpts } from './QueryRunner.js'

/**
 * A query runner over one connection of a driver that begins, commits and rolls back a transaction with methods of its
 * own (beginTransactionInTheDriver, doCommit and doRollback). The isolation level and the access mode, which those
 * methods don't take, go before in a `set transaction` statement, which applies to the next transaction.
 */
export abstract class DelegatedSetTransactionQueryRunner extends ManagedTransactionQueryRunner {
    protected doBeginTransaction(opts: BeginTransactionOpts, context: QueryContext): Promise<void> {
        // It throws, before anything is sent, for an option the database doesn't offer
        const sql = this.createSetTransactionQuery(opts)
        if (!sql) {
            return this.beginTransactionInTheDriver(opts, context)
        }
        return this.doSetTransaction(sql, opts, context).then(() => this.beginTransactionInTheDriver(opts, context))
    }
    /** Begins the transaction with the method of the driver */
    protected abstract beginTransactionInTheDriver(opts: BeginTransactionOpts, context: QueryContext): Promise<void>
    /** Runs the `set transaction` statement */
    protected doSetTransaction(sql: string, _opts: BeginTransactionOpts, context: QueryContext): Promise<void> {
        return this.executeMutation(sql, [], context).then(nothing)
    }
    /** The `set transaction` statement with the isolation level and the access mode, or undefined without them */
    protected createSetTransactionQuery(opts: BeginTransactionOpts): string | undefined {
        const options = this.createBeginTransactionOptions(opts)
        return options ? 'set transaction ' + options : undefined
    }
}
