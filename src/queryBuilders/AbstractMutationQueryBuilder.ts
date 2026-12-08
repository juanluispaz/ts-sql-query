import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { AnyTableOrView } from '../tables/TableOrViewLike.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { AbstractQueryBuilder } from './AbstractQueryBuilder.js'
import type { Discovery } from '../nodes/queryPart.js'
import { QueryData } from '../nodes/QueryData.js'
import { impl } from '../nodes/impl.js'

/** The data of an insert, an update or a delete */
export abstract class MutationData extends QueryData {
    abstract withs: Array<AnyTableOrView>
    abstract customization?: object | undefined
    abstract oneColumn?: boolean | undefined

    /** Writes the SQL once and keeps it in `query`, with its params */
    abstract buildQuery(): string
    protected abstract generateWiths(): void

    override addWiths(discovery: Discovery, withs: Array<AnyTableOrView>): void {
        this.generateWiths()
        const withViews = this.withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            tableOrViewImplOf(withView).addWiths(discovery, withs)
        }
    }
}

export abstract class AbstractMutationQueryBuilder<DATA extends MutationData = MutationData> extends AbstractQueryBuilder<DATA> {
    protected abstract override facadeOf(data: DATA): AbstractMutationQueryBuilder<DATA>

    query(): string {
        return this[impl].buildQuery()
    }

    params(): unknown[] {
        const data = this[impl]
        if (!data.query) {
            data.buildQuery()
        }
        return data.params
    }

    customizeQuery(customization: object): AbstractMutationQueryBuilder<DATA> {
        const result = this[impl].derive()
        result.customization = customization
        return this.facadeOf(result)
    }

    returning(columns: object): AbstractMutationQueryBuilder<DATA> {
        const result = this[impl].derive()
        result.columns = columns as QueryColumns
        return this.facadeOf(result)
    }

    returningOneColumn(column: AnyValueSource): AbstractMutationQueryBuilder<DATA> {
        const result = this[impl].derive()
        result.oneColumn = true
        result.columns = { result: column }
        return this.facadeOf(result)
    }
}
export abstract class AbstractSetsQueryBuilder<DATA extends MutationData = MutationData> extends AbstractMutationQueryBuilder<DATA> {
    protected abstract override facadeOf(data: DATA): AbstractSetsQueryBuilder<DATA>

    abstract set(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfSet(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfSetIfValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfNotSet(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfNotSetIfValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract ignoreIfSet(...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract keepOnly(...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract setIfHasValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfHasValueIfValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfHasNoValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract setIfHasNoValueIfValue(columns: object): AbstractSetsQueryBuilder<DATA>
    abstract ignoreIfHasValue(...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract ignoreIfHasNoValue(...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract ignoreAnySetWithNoValue(): AbstractSetsQueryBuilder<DATA>
    abstract disallowIfSet(error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract disallowIfNotSet(error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract disallowIfValue(error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract disallowIfNoValue(error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA>
    abstract disallowAnyOtherSet(error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA>

    setWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.set(columns)
        }
        return this
    }
    setIfValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfValue(columns)
        }
        return this
    }
    setIfSetWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfSet(columns)
        }
        return this
    }
    setIfSetIfValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfSetIfValue(columns)
        }
        return this
    }
    setIfNotSetWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfNotSet(columns)
        }
        return this
    }
    setIfNotSetIfValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfNotSetIfValue(columns)
        }
        return this
    }
    ignoreIfSetWhen(when: boolean, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.ignoreIfSet(...columns)
        }
        return this
    }
    keepOnlyWhen(when: boolean, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.keepOnly(...columns)
        }
        return this
    }

    setIfHasValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfHasValue(columns)
        }
        return this
    }
    setIfHasValueIfValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfHasValueIfValue(columns)
        }
        return this
    }
    setIfHasNoValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfHasNoValue(columns)
        }
        return this
    }
    setIfHasNoValueIfValueWhen(when: boolean, columns: object): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.setIfHasNoValueIfValue(columns)
        }
        return this
    }
    ignoreIfHasValueWhen(when: boolean, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.ignoreIfHasValue(...columns)
        }
        return this
    }
    ignoreIfHasNoValueWhen(when: boolean, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.ignoreIfHasNoValue(...columns)
        }
        return this
    }
    ignoreAnySetWithNoValueWhen(when: boolean): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.ignoreAnySetWithNoValue()
        }
        return this
    }

    disallowIfSetWhen(when: boolean, error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.disallowIfSet(error, ...columns)
        }
        return this
    }
    disallowIfNotSetWhen(when: boolean, error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.disallowIfNotSet(error, ...columns)
        }
        return this
    }
    disallowIfValueWhen(when: boolean, error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.disallowIfValue(error, ...columns)
        }
        return this
    }
    disallowIfNoValueWhen(when: boolean, error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.disallowIfNoValue(error, ...columns)
        }
        return this
    }
    disallowAnyOtherSetWhen(when: boolean, error: string | Error, ...columns: string[]): AbstractSetsQueryBuilder<DATA> {
        if (when) {
            return this.disallowAnyOtherSet(error, ...columns)
        }
        return this
    }
}
