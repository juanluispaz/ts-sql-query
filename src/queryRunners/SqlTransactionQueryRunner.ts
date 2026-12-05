import { ManagedTransactionQueryRunner, nothing } from './ManagedTransactionQueryRunner.js'
import type { BeginTransactionOpts, CommitOpts, RollbackOpts } from './QueryRunner.js'

/**
 * A query runner over one connection of a driver whose transactions begin and end with SQL: `begin transaction`, with
 * its isolation level and access mode, `commit` and `rollback`, each one run as a statement. A driver that writes
 * them in its own way overrides createBeginTransactionQuery, or the method that runs each of them.
 */
export abstract class SqlTransactionQueryRunner extends ManagedTransactionQueryRunner {
    protected doBeginTransaction(opts: BeginTransactionOpts): Promise<void> {
        return this.executeBeginTransactionQuery(this.createBeginTransactionQuery(opts), []).then(nothing)
    }
    protected doCommit(_opts: CommitOpts): Promise<void> {
        return this.executeCommitQuery('commit', []).then(nothing)
    }
    protected doRollback(_opts: RollbackOpts): Promise<void> {
        return this.executeRollbackQuery('rollback', []).then(nothing)
    }
    /** Runs the statement that begins a transaction */
    protected executeBeginTransactionQuery(query: string, params: any[]): Promise<number> {
        return this.executeMutation(query, params)
    }
    /** Runs the commit */
    protected executeCommitQuery(query: string, params: any[]): Promise<number> {
        return this.executeMutation(query, params)
    }
    /** Runs the rollback */
    protected executeRollbackQuery(query: string, params: any[]): Promise<number> {
        return this.executeMutation(query, params)
    }
    /** The statement that begins a transaction; it throws for an isolation level or an access mode the database doesn't offer */
    protected createBeginTransactionQuery(opts: BeginTransactionOpts): string {
        const options = this.createBeginTransactionOptions(opts)
        return options ? 'begin transaction ' + options : 'begin transaction'
    }
}
