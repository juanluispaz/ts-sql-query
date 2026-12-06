// A query runner that forwards every call to the runner it wraps and does
// nothing else: an InterceptorQueryRunner with empty hooks, the public base a
// user extends to wrap a runner. The tests extend it to change one call
// (FaultInjectingQueryRunner, a rollback that fails) and leave the rest as the
// wrapped runner does it.

import { InterceptorQueryRunner, type QueryRunner } from '#ts-sql-query'

export class PassThroughQueryRunner<T extends QueryRunner = QueryRunner> extends InterceptorQueryRunner<void, T> {
    onQuery(): void {}
    onQueryResult(): void {}
    onQueryError(): void {}
}
