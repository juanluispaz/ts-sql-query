import type { TypeAdapter } from '../typeAdapters/TypeAdapter.js'
import type { Sequence } from '../expressions/sequence.js'
import { AbstractConnection } from './AbstractConnection.js'
import { SequenceQueryBuilder } from '../queryBuilders/SequenceQueryBuilder.js'
import type { NDB, NNoTableOrViewRequired } from '../vocabulary/sourceName.js'
import type { DataTypeName, DataTypeValueSourceOfName } from '../typeSystem/dataTypeNames.js'
import type { AnyTypeClass, TypeClass, ValueSource } from '../typeSystem/base.js'
import type { AnyNullableType } from '../typeSystem/nullable.js'
import { __dataTypeClassFrom } from '../typeSystem/dataTypeClasses.js'

export abstract class AbstractAdvancedConnection<DB extends NDB> extends AbstractConnection<DB> {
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
    protected sequence<TYPE extends AnyNullableType>(name: string, type: TypeClass<TYPE>, adapter?: TypeAdapter): Sequence<ValueSource<NNoTableOrViewRequired<DB>, TYPE, 'required'>>
    protected sequence<_T>(name: string, type: string | AnyTypeClass, adapter?: TypeAdapter): Sequence<any> {
        return new SequenceQueryBuilder(name, __dataTypeClassFrom(type), adapter)
    }
}