import type { QueryColumns } from '../sqlBuilders/SqlBuilder.js'
import type { DBColumn } from '../utils/Column.js'
import type { AnyTableOrView, HasIsValue, IWithView } from '../utils/ITableOrView.js'
import type { AnyValueSource } from '../typeSystem/valueSource.js'
import { __asTableOrViewRoot } from '../internal/TableOrViewRoot.js'
import { AbstractQueryBuilder } from './AbstractQueryBuilder.js'

/**
 * What the insert, the update and the delete share. None creates a field (the abstract ones only name what each class
 * of query has): the fields are created by each class of query and written by its copy constructor.
 */
export abstract class AbstractMutationQueryBuilder extends AbstractQueryBuilder {
    abstract __withs: Array<IWithView<any>>
    abstract __customization?: object | undefined
    abstract __oneColumn?: boolean | undefined

    abstract query(): string
    abstract __generateWiths(): void

    params(): any[] {
        if (!this.__query) {
            this.query()
        }
        return this.__params
    }

    customizeQuery(customization: any): any {
        const result = this.__derive()
        result.__customization = customization
        return result
    }

    returning(columns: any): any {
        const result = this.__derive()
        result.__columns = columns as QueryColumns
        return result
    }

    returningOneColumn(column: AnyValueSource): any {
        const result = this.__derive()
        result.__oneColumn = true
        result.__columns = { 'result': column }
        return result
    }

    __addWiths(sqlBuilder: HasIsValue, withs: Array<IWithView<any>>): void {
        this.__generateWiths()
        const withViews = this.__withs
        for (let i = 0, length = withViews.length; i < length; i++) {
            const withView = withViews[i]!
            __asTableOrViewRoot(withView).__addWiths(sqlBuilder, withs)
        }
    }

    __registerTableOrView(_sqlBuilder: HasIsValue, _requiredTablesOrViews: Set<AnyTableOrView>): void {
        // do nothing because it is not possible to add external dependency
    }
    __registerRequiredColumn(_sqlBuilder: HasIsValue, _requiredColumns: Set<DBColumn>, _onlyForTablesOrViews: Set<AnyTableOrView>): void {
        // do nothing because it is not possible to add external dependency
    }
    __getOldValues(_sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        // old values fake table is not possible to be used here
        return undefined
    }
    __getValuesForInsert(_sqlBuilder: HasIsValue): AnyTableOrView | undefined {
        // values for insert fake table is not possible to be used here
        return undefined
    }
}

/** What the insert and the update share: the `*When` forms of the methods about the values to set */
export abstract class AbstractSetsQueryBuilder extends AbstractMutationQueryBuilder {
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
