import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { IWithView } from '../tables/ITableOrView.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { tableOrViewImplOf } from '../tables/TableOrViewImpl.js'
import { AbstractQueryBuilder } from './AbstractQueryBuilder.js'
import type { Discovery } from '../nodes/queryPart.js'
import { QueryData } from '../nodes/QueryData.js'
import { impl } from '../nodes/impl.js'

/** The data of an insert, an update or a delete */
export abstract class MutationData extends QueryData {
    abstract __withs: Array<IWithView<any>>
    abstract __customization?: object | undefined
    abstract __oneColumn?: boolean | undefined

    /** Writes the SQL once and keeps it in `query`, with its params */
    abstract buildQuery(): string
    protected abstract __generateWiths(): void

    override addWiths(discovery: Discovery, withs: Array<IWithView<any>>): void {
        this.__generateWiths()
        const withViews = this.__withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            tableOrViewImplOf(withView).addWiths(discovery, withs)
        }
    }
}

export abstract class AbstractMutationQueryBuilder<DATA extends MutationData = MutationData> extends AbstractQueryBuilder<DATA> {
    query(): string {
        return this[impl].buildQuery()
    }

    params(): any[] {
        const data = this[impl]
        if (!data.query) {
            data.buildQuery()
        }
        return data.params!
    }

    customizeQuery(customization: any): any {
        const result = this[impl].derive()
        result.__customization = customization
        return this.facadeOf(result)
    }

    returning(columns: any): any {
        const result = this[impl].derive()
        result.columns = columns as QueryColumns
        return this.facadeOf(result)
    }

    returningOneColumn(column: AnyValueSource): any {
        const result = this[impl].derive()
        result.__oneColumn = true
        result.columns = { 'result': column }
        return this.facadeOf(result)
    }
}
export abstract class AbstractSetsQueryBuilder<DATA extends MutationData = MutationData> extends AbstractMutationQueryBuilder<DATA> {
    abstract set(columns: any): any
    abstract setIfValue(columns: any): any
    abstract setIfSet(columns: any): any
    abstract setIfSetIfValue(columns: any): any
    abstract setIfNotSet(columns: any): any
    abstract setIfNotSetIfValue(columns: any): any
    abstract ignoreIfSet(...columns: any[]): any
    abstract keepOnly(...columns: any[]): any
    abstract setIfHasValue(columns: any): any
    abstract setIfHasValueIfValue(columns: any): any
    abstract setIfHasNoValue(columns: any): any
    abstract setIfHasNoValueIfValue(columns: any): any
    abstract ignoreIfHasValue(...columns: any[]): any
    abstract ignoreIfHasNoValue(...columns: any[]): any
    abstract ignoreAnySetWithNoValue(): any
    abstract disallowIfSet(error: string | Error, ...columns: any[]): any
    abstract disallowIfNotSet(error: string | Error, ...columns: any[]): any
    abstract disallowIfValue(error: string | Error, ...columns: any[]): any
    abstract disallowIfNoValue(error: string | Error, ...columns: any[]): any
    abstract disallowAnyOtherSet(error: string | Error, ...columns: any[]): any

    setWhen(when: boolean, columns: any): any {
        if (when) {
            return this.set(columns)
        }
        return this
    }
    setIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfValue(columns)
        }
        return this
    }
    setIfSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfSet(columns)
        }
        return this
    }
    setIfSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfSetIfValue(columns)
        }
        return this
    }
    setIfNotSetWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfNotSet(columns)
        }
        return this
    }
    setIfNotSetIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfNotSetIfValue(columns)
        }
        return this
    }
    ignoreIfSetWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfSet(...columns)
        }
        return this
    }
    keepOnlyWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.keepOnly(...columns)
        }
        return this
    }

    setIfHasValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasValue(columns)
        }
        return this
    }
    setIfHasValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasValueIfValue(columns)
        }
        return this
    }
    setIfHasNoValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasNoValue(columns)
        }
        return this
    }
    setIfHasNoValueIfValueWhen(when: boolean, columns: any): any {
        if (when) {
            return this.setIfHasNoValueIfValue(columns)
        }
        return this
    }
    ignoreIfHasValueWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfHasValue(...columns)
        }
        return this
    }
    ignoreIfHasNoValueWhen(when: boolean, ...columns: any[]): any {
        if (when) {
            return this.ignoreIfHasNoValue(...columns)
        }
        return this
    }
    ignoreAnySetWithNoValueWhen(when: boolean): any {
        if (when) {
            return this.ignoreAnySetWithNoValue()
        }
        return this
    }

    disallowIfSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfSet(error, ...columns)
        }
        return this
    }
    disallowIfNotSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfNotSet(error, ...columns)
        }
        return this
    }
    disallowIfValueWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfValue(error, ...columns)
        }
        return this
    }
    disallowIfNoValueWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowIfNoValue(error, ...columns)
        }
        return this
    }
    disallowAnyOtherSetWhen(when: boolean, error: string | Error, ...columns: any[]): any {
        if (when) {
            return this.disallowAnyOtherSet(error, ...columns)
        }
        return this
    }
}
