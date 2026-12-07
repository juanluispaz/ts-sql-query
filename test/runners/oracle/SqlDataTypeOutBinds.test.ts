// What the Oracle runner does with the SQL data type of a column (withSqlDataType): the returning of a column that is a
// large object of text, or a text computed from one, is received in an OUT bind of a CLOB, whole, without giving the type
// in driverTypeOf, and a text of a known length in a buffer of that length; an object of a JSON column is bound as a
// JSON.

import { afterAll, beforeAll, describe, expect, test } from '../../lib/testRunner.js'
import { OracleConnection } from '#ts-sql-query/oracle'
import { OracleDBQueryRunner } from '#ts-sql-query/oracle/oracledb'
import { isRealDbEnabled } from '../../lib/backends.js'
import { acquireRunnerTestDatabase } from '../../db/oracle/runners.js'
import { EqualableType, Table, withSqlDataType, type QueryContext } from '#ts-sql-query'

// The data types of the values of the user, each one a class of the family of its values
abstract class DocType extends EqualableType<{ a: number }, 'Doc'> {
    static override readonly type = 'Doc'
}

class DBConnection extends OracleConnection<'DBConnection'> {}
class TNote extends Table<DBConnection, 'TNote'> {
    id = this.primaryKey('id', 'int')
    body = this.optionalColumn('body', 'string', withSqlDataType({ family: 'character string', largeObject: true }))
    plain = this.optionalColumn('plain', 'string')
    code = this.optionalColumn('code', 'string', withSqlDataType({ family: 'character string', length: 10, lengthUnit: 'characters' }))
    constructor() {
        super('rt_sql_type_note')
    }
}
const tNote = new TNote()
class TDocument extends Table<DBConnection, 'TDocument'> {
    id = this.primaryKey('id', 'int')
    doc = this.optionalColumn('doc', DocType, withSqlDataType({ family: 'document', format: 'json' }))
    constructor() {
        super('rt_sql_type_document')
    }
}
const tDocument = new TDocument()

// A text of 40,000 characters travels as a CLOB both ways: alone it takes about a second, but with every engine of
// the matrix running at once the Oracle container can take much longer, as the suite of the contract allows
const LONG_TEXT_TIMEOUT = 300_000

// The binds the runner gives oracledb, kept to look at them
class InspectedRunner extends OracleDBQueryRunner {
    lastBinds: Record<string, any> | undefined
    protected override bindParams(params: readonly unknown[], context: QueryContext, resolveOutBinds?: boolean, procedure?: boolean): Record<string, any> {
        this.lastBinds = super.bindParams(params, context, resolveOutBinds, procedure)
        return this.lastBinds
    }
}

describe.skipIf(!isRealDbEnabled('oracle', 'docker', 'newest', 'oracledb'))('Oracle: the OUT bind of a returning, from the SQL data type of its column', () => {
    let db: Awaited<ReturnType<typeof acquireRunnerTestDatabase>> | undefined
    let connection: import('oracledb').Connection | undefined
    beforeAll(async () => {
        db = await acquireRunnerTestDatabase()
        const oracledb = (await import('oracledb')).default
        connection = await oracledb.getConnection({ user: db.user, password: db.password, connectString: db.connectString })
        try {
            await connection.execute('drop table rt_sql_type_note purge')
        } catch {
            /* it doesn't exist */
        }
        try {
            await connection.execute('drop table rt_sql_type_document purge')
        } catch {
            /* it doesn't exist */
        }
        await connection.execute('create table rt_sql_type_note (id number primary key, body clob, plain clob, code varchar2(10 char))')
        await connection.execute('create table rt_sql_type_document (id number primary key, doc json)')
    }, 300_000)
    afterAll(async () => {
        try {
            await connection?.execute('drop table rt_sql_type_note purge')
        } catch {
            /* already dropped */
        }
        try {
            await connection?.execute('drop table rt_sql_type_document purge')
        } catch {
            /* already dropped */
        }
        await connection?.close()
        await db?.release()
    }, 300_000)

    test(
        'a-large-object-of-text-is-returned-whole',
        async () => {
            const runner = new InspectedRunner(connection!)
            const conn = new DBConnection(runner)
            const long = 'x'.repeat(40_000)
            const row = await conn
                .insertInto(tNote)
                .set({ id: 1, body: long, code: 'abc' })
                .returning({ body: tNote.body, code: tNote.code })
                .executeInsertOne()
            expect(row.body?.length).toBe(40_000)
            expect(row.code).toBe('abc')
            const outBinds = Object.values(runner.lastBinds!).filter((bind) => bind && typeof bind === 'object' && 'dir' in bind)
            // The CLOB, as a CLOB; the text of 10 characters in a buffer of 10 characters of 4 bytes
            expect(outBinds.map((bind) => ({ type: bind.type?.name, maxSize: bind.maxSize }))).toEqual([
                { type: 'DB_TYPE_CLOB', maxSize: 32767 },
                { type: undefined, maxSize: 40 },
            ])
        },
        LONG_TEXT_TIMEOUT,
    )

    test(
        'a-text-computed-from-a-large-object-is-returned-whole',
        async () => {
            // The concat of a CLOB is a CLOB for Oracle: it is received in a CLOB, not in a buffer of text (ORA-22835)
            const runner = new InspectedRunner(connection!)
            const conn = new DBConnection(runner)
            const long = 'x'.repeat(40_000)
            await conn.insertInto(tNote).set({ id: 3, body: long }).executeInsert()
            const row = await conn
                .update(tNote)
                .set({ code: 'a' })
                .where(tNote.id.equals(3))
                .returning({ body: tNote.body.concat('y') })
                .executeUpdateOne()
            expect(row.body?.length).toBe(40_001)
            const outBinds = Object.values(runner.lastBinds!).filter((bind) => bind && typeof bind === 'object' && 'dir' in bind)
            expect(outBinds.map((bind) => ({ type: bind.type?.name, maxSize: bind.maxSize }))).toEqual([{ type: 'DB_TYPE_CLOB', maxSize: 32767 }])
        },
        LONG_TEXT_TIMEOUT,
    )

    test(
        'without-a-sql-data-type-a-long-text-is-rejected',
        async () => {
            const conn = new DBConnection(new OracleDBQueryRunner(connection!))
            let error: unknown
            try {
                await conn
                    .insertInto(tNote)
                    .set({ id: 2, plain: 'y'.repeat(40_000) })
                    .returning({ plain: tNote.plain })
                    .executeInsertOne()
            } catch (e) {
                error = e
            }
            expect(String(error)).toMatch(/ORA-|NJS-|DPI-/)
        },
        LONG_TEXT_TIMEOUT,
    )

    test(
        'an-object-of-a-json-column-is-bound-as-a-json',
        async () => {
            // Without a type, oracledb rejects an object (NJS-044)
            const conn = new DBConnection(new OracleDBQueryRunner(connection!))
            await conn
                .insertInto(tDocument)
                .set({ id: 1, doc: { a: 1 } })
                .executeInsert()
            const stored = (await connection!.execute<[string]>('select json_serialize(doc) from rt_sql_type_document')).rows
            expect(stored).toEqual([['{"a":1}']])
            expect(await conn.selectFrom(tDocument).selectOneColumn(tDocument.doc).executeSelectMany()).toEqual([{ a: 1 }])
        },
        LONG_TEXT_TIMEOUT,
    )
})
