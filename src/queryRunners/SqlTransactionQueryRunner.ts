import { ManagedTransactionQueryRunner, nothing } from './ManagedTransactionQueryRunner.js'
import type { QueryContext } from './QueryContext.js'
import type { BeginTransactionOpts, CommitOpts, RollbackOpts } from './QueryRunner.js'

/**
 * A query runner over one connection of a driver whose transactions begin and end with SQL: `begin transaction`, with
 * its isolation level and access mode, `commit` and `rollback`, each one run as a statement. A driver that writes
 * them in its own way overrides createBeginTransactionQuery, or the method that runs each of them.
 */
export abstract class SqlTransactionQueryRunner extends ManagedTransactionQueryRunner {
    protected doBeginTransaction(opts: BeginTransactionOpts, context: QueryContext): Promise<void> {
        return this.executeBeginTransactionQuery(this.createBeginTransactionQuery(opts), [], context).then(nothing)
    }
    protected doCommit(_opts: CommitOpts, context: QueryContext): Promise<void> {
        return this.executeCommitQuery('commit', [], context).then(nothing)
    }
    protected doRollback(_opts: RollbackOpts, context: QueryContext): Promise<void> {
        return this.executeRollbackQuery('rollback', [], context).then(nothing)
    }
    /** Runs the statement that begins a transaction */
    protected executeBeginTransactionQuery(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeMutation(query, params, context)
    }
    /** Runs the commit */
    protected executeCommitQuery(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeMutation(query, params, context)
    }
    /** Runs the rollback */
    protected executeRollbackQuery(query: string, params: readonly unknown[], context: QueryContext): Promise<number> {
        return this.executeMutation(query, params, context)
    }
    /** The statement that begins a transaction; it throws for an isolation level or an access mode the database doesn't offer */
    protected createBeginTransactionQuery(opts: BeginTransactionOpts): string {
        const options = this.createBeginTransactionOptions(opts)
        return options ? 'begin transaction ' + options : 'begin transaction'
    }
}
