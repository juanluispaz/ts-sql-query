import type { SqlBuilder } from '../sqlBuilders/SqlBuilder.js'
import type { TypeAdapter } from '../TypeAdapter.js'
import type { QueryRunner } from '../queryRunners/QueryRunner.js'
import type { Sequence } from '../expressions/sequence.js'
import { AbstractConnection } from './AbstractConnection.js'
import { SequenceQueryBuilder } from '../queryBuilders/SequenceQueryBuilder.js'
import type { NDB, NNoTableOrViewRequired } from '../utils/sourceName.js'
import type { DataTypeName, DataTypeValueSourceOfName } from '../typeSystem/dataTypeNames.js'
import type { AnyTypeClass, TypeClass, ValueSource } from '../typeSystem/base.js'
import type { NullableType } from '../typeSystem/nullable.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'

export abstract class AbstractAdvancedConnection</*in|out*/ DB extends NDB> extends AbstractConnection<DB> {

    /** A connection that sends its queries through the query runner given, written by the SQL builder given */
    constructor(queryRunner: QueryRunner, sqlBuilder: SqlBuilder) {
        super(queryRunner, sqlBuilder)
    }

    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends DataTypeName>(name: string, type: TYPE, adapter?: TypeAdapter): Sequence<DataTypeValueSourceOfName<TYPE, NNoTableOrViewRequired<DB>, 'required'>>
    /**
     * A sequence of the database, with its name and the data type of its values, declared as a property of the
     * connection: `nextValue()` and `currentValue()` give a value to use in a query, like the value of a column in an
     * insert
     */
    protected sequence<TYPE extends NullableType<any>>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): Sequence<ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'required'>>
    protected sequence<_T>(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): Sequence<any> {
        return new SequenceQueryBuilder(name, __dataTypeClassFrom(type), adapter)
    }
}