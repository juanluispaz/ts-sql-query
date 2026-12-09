// A valueWhenNull('') read as null rejects with MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE, and its message says why the
// empty text was null: the connection without allowEmptyString sends it as null; Oracle takes it as null, also with
// allowEmptyString; elsewhere, with allowEmptyString, only the conversion of its data type can send it as null.

import { describe, expect, test } from '../../lib/testRunner.js'
import { PostgreSqlConnection } from '#ts-sql-query/postgresql'
import { OracleConnection } from '#ts-sql-query/oracle'
import { MockQueryRunner, StringType, Table, TsSqlError, type QueryRunner, type TypeAdapterValueToDBContext } from '#ts-sql-query'

class PostgreSqlDB extends PostgreSqlConnection<'PostgreSqlDB'> {
    constructor(queryRunner: QueryRunner, allowEmptyString: boolean) {
        super(queryRunner)
        this.allowEmptyString = allowEmptyString
    }
}

// Sends every empty text as null, with allowEmptyString
class EmptyTextAsNullDB extends PostgreSqlConnection<'EmptyTextAsNullDB'> {
    constructor(queryRunner: QueryRunner) {
        super(queryRunner)
        this.allowEmptyString = true
    }
    protected override transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext): unknown {
        if (value === '') {
            return null
        }
        return super.transformValueToDB(value, context)
    }
}

class OracleDB extends OracleConnection<'OracleDB'> {
    constructor(queryRunner: QueryRunner) {
        super(queryRunner)
        this.allowEmptyString = true
    }
}

class TPostgreSql extends Table<PostgreSqlDB, 'TPostgreSql'> {
    body = this.optionalColumn('body', StringType)
    constructor() {
        super('issue')
    }
}
class TEmptyTextAsNull extends Table<EmptyTextAsNullDB, 'TEmptyTextAsNull'> {
    body = this.optionalColumn('body', StringType)
    constructor() {
        super('issue')
    }
}
class TOracle extends Table<OracleDB, 'TOracle'> {
    body = this.optionalColumn('body', StringType)
    constructor() {
        super('issue')
    }
}

const runner = () => new MockQueryRunner(() => [{ b: null }])

function messageOfTheRejection(promise: Promise<unknown>): Promise<string> {
    return promise.then(
        () => 'no rejection',
        (e: unknown) => {
            expect(e instanceof TsSqlError && e.errorReason.reason).toBe('MANDATORY_VALUE_NOT_RECEIVED_FROM_DATABASE')
            return e instanceof Error ? e.message : String(e)
        },
    )
}

describe('ValueWhenNullOfEmptyTextMessage', () => {
    test('without-allow-empty-string-the-connection-sends-it-as-null', async () => {
        const t = new TPostgreSql()
        const message = await messageOfTheRejection(
            new PostgreSqlDB(runner(), false)
                .selectFrom(t)
                .select({ b: t.body.valueWhenNull('') })
                .executeSelectMany(),
        )
        expect(message).toContain("valueWhenNull('') gives no value on a connection without allowEmptyString: an empty text is no value there")
    })

    test('on-oracle-the-database-takes-it-as-null', async () => {
        const t = new TOracle()
        const message = await messageOfTheRejection(
            new OracleDB(runner())
                .selectFrom(t)
                .select({ b: t.body.valueWhenNull('') })
                .executeSelectMany(),
        )
        expect(message).toContain("valueWhenNull('') gives no value on this database: an empty text is null there, also with allowEmptyString")
    })

    test('elsewhere-with-allow-empty-string-the-conversion-sends-it-as-null', async () => {
        const t = new TEmptyTextAsNull()
        const message = await messageOfTheRejection(
            new EmptyTextAsNullDB(runner())
                .selectFrom(t)
                .select({ b: t.body.valueWhenNull('') })
                .executeSelectMany(),
        )
        expect(message).toContain("valueWhenNull('') gives no value: the conversion of its data type sends the empty text as null")
        expect(message).not.toContain('on this database')
    })
})
