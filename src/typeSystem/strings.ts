import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily } from './dataTypeOfName.js'
import { ComparableType } from './comparable.js'
import type { OperandOfType, OptionalityOf, SourceOf, DataTypeOf, ValueSource, NumberOperand } from './base.js'
import { BooleanConditionType, type BooleanType, type IfValueSource } from './logical.js'
import type { CombinedOptionality, MergeRequired, KeepOutsideRow } from './valueSource.js'
import type { operandTypeName, typeName } from '../vocabulary/marks.js'
import { exposeFilterOperations, filterOperation } from './filterOperations.js'
import { IntType } from './number.js'
import { typeClassOf } from '../nodes/dataTypeClassOf.js'
import {
    newSqlOperation1ValueSourceIfValueOrIgnore,
    newSqlOperation1ValueSourceIfValueOrNoop,
    newSqlOperation2ValueSourceIfValueOrIgnore,
} from '../nodes/ifValue.js'
import { getOptionalType2, getOptionalType3, getRequiredType2 } from '../nodes/operands.js'
import { newSqlOperation1ValueSource, newSqlOperation2ValueSource, newSqlOperationCollateValueSource, operation0 } from '../nodes/operations.js'
import { keptClassOf, computedTextClassOf } from '../nodes/adaptedTypeClass.js'
import { asNodeValueSource } from '../nodes/ValueSourceNode.js'
import { impl } from '../nodes/impl.js'
import { ComparableTypeWithoutOf } from './comparable.js'

/** What a position that takes a text accepts */
export type StringOperand = OperandOfType<'type:string:'>

/** The type in the database of a text */
const stringSqlDataType: SqlDataType = { family: 'character string' }

/** The family of the texts: what every text offers. Its only data type is StringType; a data type of the user doesn't extend it */
export abstract class StringsType<VALUE_TYPE> extends ComparableTypeWithoutOf<VALUE_TYPE, string> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly [filterOperation] = exposeFilterOperations(this, ComparableType, [
        'equalsInsensitiveIfValue',
        'equalsInsensitive',
        'notEqualsInsensitiveIfValue',
        'notEqualsInsensitive',
        'likeIfValue',
        'like',
        'notLikeIfValue',
        'notLike',
        'likeInsensitiveIfValue',
        'likeInsensitive',
        'notLikeInsensitiveIfValue',
        'notLikeInsensitive',
        'startsWithIfValue',
        'startsWith',
        'notStartsWithIfValue',
        'notStartsWith',
        'endsWithIfValue',
        'endsWith',
        'notEndsWithIfValue',
        'notEndsWith',
        'startsWithInsensitiveIfValue',
        'startsWithInsensitive',
        'notStartsWithInsensitiveIfValue',
        'notStartsWithInsensitive',
        'endsWithInsensitiveIfValue',
        'endsWithInsensitive',
        'notEndsWithInsensitiveIfValue',
        'notEndsWithInsensitive',
        'containsIfValue',
        'contains',
        'notContainsIfValue',
        'notContains',
        'containsInsensitiveIfValue',
        'containsInsensitive',
        'notContainsInsensitiveIfValue',
        'notContainsInsensitive',
    ])
    declare [filterOperation]: (typeof StringsType)[typeof filterOperation]

    // Comparisons of texts
    /**
     * As `equalsInsensitive`, but the condition disappears when the value is missing: null, undefined, an empty
     * string (unless the connection allows empty strings) or an empty array.
     */
    equalsInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    equalsInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('equalsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text equals the value ignoring case: `<this> = <value>`, case-insensitive.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides.
     */
    equalsInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text equals the value ignoring case: `<this> = <value>`, case-insensitive.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides.
     */
    equalsInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    equalsInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('equalsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notEqualsInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    notEqualsInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notEqualsInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notEqualsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text is different from the value ignoring case: `<this> <> <value>`, case-insensitive.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides.
     */
    notEqualsInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text is different from the value ignoring case: `<this> <> <value>`, case-insensitive.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides.
     */
    notEqualsInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notEqualsInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('notEqualsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `like`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    likeIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    likeIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('like', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text matches the pattern: `<this> like <pattern>`, where `%` matches any sequence of
     * characters and `_` one character.
     */
    like(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text matches the pattern: `<this> like <pattern>`, where `%` matches any sequence of
     * characters and `_` one character.
     */
    like<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    like(value: unknown): unknown {
        return newSqlOperation1ValueSource('like', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notLike`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    notLikeIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notLikeIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notLike', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text doesn't match the pattern: `<this> not like <pattern>`, where `%` matches any sequence of
     * characters and `_` one character.
     */
    notLike(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text doesn't match the pattern: `<this> not like <pattern>`, where `%` matches any sequence of
     * characters and `_` one character.
     */
    notLike<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notLike(value: unknown): unknown {
        return newSqlOperation1ValueSource('notLike', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `likeInsensitive`, but the condition disappears when the value is missing: null, undefined, an empty
     * string (unless the connection allows empty strings) or an empty array.
     */
    likeInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    likeInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('likeInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `like`, ignoring case: whether the text matches the pattern, where `%` matches any sequence of
     * characters and `_` one character.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    likeInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `like`, ignoring case: whether the text matches the pattern, where `%` matches any sequence of
     * characters and `_` one character.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    likeInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    likeInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('likeInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notLikeInsensitive`, but the condition disappears when the value is missing: null, undefined, an empty
     * string (unless the connection allows empty strings) or an empty array.
     */
    notLikeInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notLikeInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notLikeInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notLike`, ignoring case: whether the text doesn't match the pattern, where `%` matches any sequence of
     * characters and `_` one character.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notLikeInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `notLike`, ignoring case: whether the text doesn't match the pattern, where `%` matches any sequence of
     * characters and `_` one character.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notLikeInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notLikeInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('notLikeInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `startsWith`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    startsWithIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    startsWithIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('startsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text starts with the value: `<this> like '<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    startsWith(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text starts with the value: `<this> like '<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    startsWith<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    startsWith(value: unknown): unknown {
        return newSqlOperation1ValueSource('startsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notStartsWith`, but the condition disappears when the value is missing: null, undefined, an empty
     * string (unless the connection allows empty strings) or an empty array.
     */
    notStartsWithIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notStartsWithIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notStartsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text doesn't start with the value: `<this> not like '<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notStartsWith(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text doesn't start with the value: `<this> not like '<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notStartsWith<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notStartsWith(value: unknown): unknown {
        return newSqlOperation1ValueSource('notStartsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `endsWith`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    endsWithIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    endsWithIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('endsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text ends with the value: `<this> like '%<value>'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    endsWith(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text ends with the value: `<this> like '%<value>'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    endsWith<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    endsWith(value: unknown): unknown {
        return newSqlOperation1ValueSource('endsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notEndsWith`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    notEndsWithIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notEndsWithIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notEndsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text doesn't end with the value: `<this> not like '%<value>'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notEndsWith(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text doesn't end with the value: `<this> not like '%<value>'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notEndsWith<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notEndsWith(value: unknown): unknown {
        return newSqlOperation1ValueSource('notEndsWith', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `startsWithInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    startsWithInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    startsWithInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('startsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `startsWith`, ignoring case: whether the text starts with the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    startsWithInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `startsWith`, ignoring case: whether the text starts with the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    startsWithInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    startsWithInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('startsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notStartsWithInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    notStartsWithInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notStartsWithInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notStartsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notStartsWith`, ignoring case: whether the text doesn't start with the value. The `%` and `_` in the
     * value match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notStartsWithInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `notStartsWith`, ignoring case: whether the text doesn't start with the value. The `%` and `_` in the
     * value match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notStartsWithInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notStartsWithInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('notStartsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `endsWithInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    endsWithInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    endsWithInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('endsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `endsWith`, ignoring case: whether the text ends with the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    endsWithInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `endsWith`, ignoring case: whether the text ends with the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    endsWithInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    endsWithInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('endsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notEndsWithInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    notEndsWithInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notEndsWithInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notEndsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notEndsWith`, ignoring case: whether the text doesn't end with the value. The `%` and `_` in the value
     * match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notEndsWithInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `notEndsWith`, ignoring case: whether the text doesn't end with the value. The `%` and `_` in the value
     * match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notEndsWithInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notEndsWithInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('notEndsWithInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `contains`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    containsIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    containsIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('contains', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text contains the value: `<this> like '%<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    contains(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text contains the value: `<this> like '%<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    contains<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    contains(value: unknown): unknown {
        return newSqlOperation1ValueSource('contains', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notContains`, but the condition disappears when the value is missing: null, undefined, an empty string
     * (unless the connection allows empty strings) or an empty array.
     */
    notContainsIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notContainsIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notContains', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * Whether the text doesn't contain the value: `<this> not like '%<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notContains(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * Whether the text doesn't contain the value: `<this> not like '%<value>%'`.
     *
     * The `%` and `_` in the value match themselves: they are escaped, not wildcards.
     */
    notContains<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notContains(value: unknown): unknown {
        return newSqlOperation1ValueSource('notContains', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `containsInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    containsInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    containsInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('containsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `contains`, ignoring case: whether the text contains the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    containsInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `contains`, ignoring case: whether the text contains the value. The `%` and `_` in the value match
     * themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    containsInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    containsInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('containsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notContainsInsensitive`, but the condition disappears when the value is missing: null, undefined, an
     * empty string (unless the connection allows empty strings) or an empty array.
     */
    notContainsInsensitiveIfValue(value: string | null | undefined): IfValueSource<SourceOf<this>, OptionalityOf<this>>
    notContainsInsensitiveIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrNoop('notContainsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    /**
     * As `notContains`, ignoring case: whether the text doesn't contain the value. The `%` and `_` in the value
     * match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notContainsInsensitive(value: string): ValueSource<SourceOf<this>, BooleanType, OptionalityOf<this>>
    /**
     * As `notContains`, ignoring case: whether the text doesn't contain the value. The `%` and `_` in the value
     * match themselves: they are escaped, not wildcards.
     *
     * How it ignores case depends on the connection: with `insensitiveCollation` it adds `collate <that
     * collation>`; with `insensitiveCollation` set to `''` it writes the plain comparison and trusts the
     * collation of the database; without it, it compares the `lower(...)` of both sides. On PostgreSQL it writes
     * `ilike` instead of `like` (unless the connection sets `useLikeInsteadOfIlike`).
     */
    notContainsInsensitive<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, BooleanType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    notContainsInsensitive(value: unknown): unknown {
        return newSqlOperation1ValueSource('notContainsInsensitive', this, value, BooleanConditionType, getOptionalType2(this, value))
    }
    // Functions of a text
    /**
     * Writes `<this> collate <collation>` (PostgreSQL quotes the name), forcing a specific collation on this string
     * expression. The result is a value source of the same data type, with the type adapter of the receiver, usable on either
     * operand of a comparison, on a projected/grouped/ordered column, or as a `replaceAll`
     * argument. `collation` is a raw dialect collation name (like `insensitiveCollation`),
     * so it is not portable across databases.
     *
     * Use it to force case-/accent-sensitivity in either direction on a single expression
     * — e.g. `.collate('Latin1_General_BIN2')` (SQL Server) for a binary comparison, or
     * `.collate('utf8mb4_0900_as_ci')` (MySQL) for case-insensitive-accent-sensitive.
     *
     * Two engine caveats (see the Collations documentation page): on PostgreSQL, forcing
     * case-insensitive *equality* needs a **non-deterministic** collation object; and on
     * SQLite `.collate()` governs `=`/`DISTINCT`/`ORDER BY`/`min`/`max` but **not** `LIKE`
     * (SQLite's `LIKE` ignores the operand collation).
     */
    collate(collation: string): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    collate(collation: string): unknown {
        const vs = asNodeValueSource(this)
        return newSqlOperationCollateValueSource(vs, collation, keptClassOf(vs, typeClassOf(vs)), vs[impl].optionalType)
    }
    /**
     * The text in lower case: `lower(<this>)`.
     */
    toLowerCase(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    toLowerCase(): unknown {
        return operation0(this, 'toLowerCase', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * The text in upper case: `upper(<this>)`.
     */
    toUpperCase(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    toUpperCase(): unknown {
        return operation0(this, 'toUpperCase', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * The number of characters of the text, as JavaScript's `length`: an int.
     *
     * On SQL Server it counts the trailing blanks too, unless the connection sets `excludeTrailingBlanksInLength`.
     */
    length(): ValueSource<SourceOf<this>, IntType, OptionalityOf<this>>
    length(): unknown {
        return operation0(this, 'length', IntType)
    }
    /**
     * The text without the spaces at its start and its end: `trim(<this>)`.
     */
    trim(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    trim(): unknown {
        return operation0(this, 'trim', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * The text without the spaces at its start: `ltrim(<this>)`.
     */
    trimLeft(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    trimLeft(): unknown {
        return operation0(this, 'trimLeft', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * The text without the spaces at its end: `rtrim(<this>)`.
     */
    trimRight(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    trimRight(): unknown {
        return operation0(this, 'trimRight', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * The text with its characters in reverse order: `reverse(<this>)`.
     */
    reverse(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    reverse(): unknown {
        return operation0(this, 'reverse', computedTextClassOf(typeClassOf(this), this))
    }
    /**
     * As `concat`, but gives the receiver unchanged when the value is missing: null, undefined or an empty
     * string (unless the connection allows empty strings).
     */
    concatIfValue(value: string | null | undefined): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    concatIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrIgnore(
            'concat',
            this,
            value,
            computedTextClassOf(typeClassOf(this), this, value),
            getOptionalType2(this, value),
        )
    }
    /**
     * The text followed by the value, as each database concatenates texts.
     *
     * A null operand makes the result null; `concatIgnoringNull` reads it as the empty string.
     */
    concat(value: string): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The text followed by the value, as each database concatenates texts.
     *
     * A null operand makes the result null; `concatIgnoringNull` reads it as the empty string.
     */
    concat<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    concat(value: unknown): unknown {
        return newSqlOperation1ValueSource('concat', this, value, computedTextClassOf(typeClassOf(this), this, value), getOptionalType2(this, value))
    }
    /**
     * {@link concatIgnoringNull} whose operand is dropped when the value is absent, the way
     * {@link concatIfValue} relates to {@link concat}: an absent value contributes nothing and
     * leaves no bound parameter behind, so a dynamic query can hand it a `string | null |
     * undefined` without branching first.
     *
     * The result keeps the RECEIVER's optionality, unlike {@link concatIgnoringNull}: whether the
     * operand that would make the result always present is there at all is only known at run time.
     */
    concatIgnoringNullIfValue(value: string | null | undefined): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    concatIgnoringNullIfValue(value: unknown): unknown {
        return newSqlOperation1ValueSourceIfValueOrIgnore(
            'concatIgnoringNull',
            this,
            value,
            computedTextClassOf(typeClassOf(this), this, value),
            getOptionalType2(this, value),
        )
    }
    /**
     * Concatenation that reads a NULL operand as the empty string, instead of propagating it the
     * way {@link concat} does: `'Issue: '.concatIgnoringNull(<null>)` is `'Issue: '`, where
     * `.concat(<null>)` is NULL.
     *
     * Because a NULL operand no longer poisons the result, ONE operand that is always present makes
     * the whole concatenation always present, which is what the returned type declares. It stays
     * optional only when EVERY operand is: what is left then is the empty string, which the library
     * gives back as absent unless the connection enables `allowEmptyString`.
     *
     * On Oracle an all-NULL concatenation answers NULL rather than the empty string — the engine's
     * own `'' IS NULL`, the same trait that keeps a `varchar2` from holding `''`.
     */
    concatIgnoringNull(value: string): ValueSource<SourceOf<this>, DataTypeOf<this>, KeepOutsideRow<OptionalityOf<this>>>
    /**
     * Concatenation that reads a NULL operand as the empty string, instead of propagating it the
     * way {@link concat} does: `'Issue: '.concatIgnoringNull(<null>)` is `'Issue: '`, where
     * `.concat(<null>)` is NULL.
     *
     * Because a NULL operand no longer poisons the result, ONE operand that is always present makes
     * the whole concatenation always present, which is what the returned type declares. It stays
     * optional only when EVERY operand is: what is left then is the empty string, which the library
     * gives back as absent unless the connection enables `allowEmptyString`.
     *
     * On Oracle an all-NULL concatenation answers NULL rather than the empty string — the engine's
     * own `'' IS NULL`, the same trait that keeps a `varchar2` from holding `''`.
     */
    concatIgnoringNull<VALUE extends StringOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, MergeRequired<OptionalityOf<this>, OptionalityOf<VALUE>>>
    concatIgnoringNull(value: unknown): unknown {
        return newSqlOperation1ValueSource(
            'concatIgnoringNull',
            this,
            value,
            computedTextClassOf(typeClassOf(this), this, value),
            getRequiredType2(this, value),
        )
    }
    /**
     * The part of the text from `start` to its end, as JavaScript's `substr(start)`: `start` counts from 0, and
     * a negative number counts from the end.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substrToEnd(start: number): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The part of the text from `start` to its end, as JavaScript's `substr(start)`: `start` counts from 0, and
     * a negative number counts from the end.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substrToEnd<VALUE extends NumberOperand>(
        start: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    substrToEnd(start: unknown): unknown {
        return newSqlOperation1ValueSource('substrToEnd', this, start, computedTextClassOf(typeClassOf(this), this), getOptionalType2(this, start))
    }
    /**
     * The part of the text from `start` to its end, as JavaScript's `substring(start)`: `start` counts from 0,
     * and a negative number is 0.
     */
    substringToEnd(start: number): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The part of the text from `start` to its end, as JavaScript's `substring(start)`: `start` counts from 0,
     * and a negative number is 0.
     */
    substringToEnd<VALUE extends NumberOperand>(
        start: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    substringToEnd(start: unknown): unknown {
        return newSqlOperation1ValueSource('substringToEnd', this, start, computedTextClassOf(typeClassOf(this), this), getOptionalType2(this, start))
    }
    /**
     * The `count` characters of the text from `start`, as JavaScript's `substr(start, count)`: `start` counts
     * from 0, a negative number counts from the end, and a negative `count` is 0.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substr(start: number, count: number): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The `count` characters of the text from `start`, as JavaScript's `substr(start, count)`: `start` counts
     * from 0, a negative number counts from the end, and a negative `count` is 0.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substr<VALUE2 extends NumberOperand>(
        start: number,
        count: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * The `count` characters of the text from `start`, as JavaScript's `substr(start, count)`: `start` counts
     * from 0, a negative number counts from the end, and a negative `count` is 0.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substr<VALUE extends NumberOperand>(
        start: VALUE,
        count: number,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /**
     * The `count` characters of the text from `start`, as JavaScript's `substr(start, count)`: `start` counts
     * from 0, a negative number counts from the end, and a negative `count` is 0.
     *
     * A negative `start` counts from the end only when it is a number, not a value source.
     */
    substr<VALUE extends NumberOperand, VALUE2 extends NumberOperand>(
        start: VALUE,
        count: VALUE2,
    ): ValueSource<
        SourceOf<this> | SourceOf<VALUE> | SourceOf<VALUE2>,
        DataTypeOf<this>,
        CombinedOptionality<CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>, OptionalityOf<VALUE2>>
    >
    substr(start: unknown, count: unknown): unknown {
        return newSqlOperation2ValueSource('substr', this, start, count, computedTextClassOf(typeClassOf(this), this), getOptionalType3(this, start, count))
    }
    /**
     * The part of the text from `start` up to `end`, not included, as JavaScript's `substring(start, end)`: the
     * positions count from 0.
     *
     * When both are numbers, a negative one is 0, and they are swapped when `start` is greater than `end`, as in
     * JavaScript.
     */
    substring(start: number, count: number): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The part of the text from `start` up to `end`, not included, as JavaScript's `substring(start, end)`: the
     * positions count from 0.
     *
     * When both are numbers, a negative one is 0, and they are swapped when `start` is greater than `end`, as in
     * JavaScript.
     */
    substring<VALUE2 extends NumberOperand>(
        start: number,
        end: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * The part of the text from `start` up to `end`, not included, as JavaScript's `substring(start, end)`: the
     * positions count from 0.
     *
     * When both are numbers, a negative one is 0, and they are swapped when `start` is greater than `end`, as in
     * JavaScript.
     */
    substring<VALUE extends NumberOperand>(
        start: VALUE,
        end: number,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /**
     * The part of the text from `start` up to `end`, not included, as JavaScript's `substring(start, end)`: the
     * positions count from 0.
     *
     * When both are numbers, a negative one is 0, and they are swapped when `start` is greater than `end`, as in
     * JavaScript.
     */
    substring<VALUE extends NumberOperand, VALUE2 extends NumberOperand>(
        start: VALUE,
        end: VALUE2,
    ): ValueSource<
        SourceOf<this> | SourceOf<VALUE> | SourceOf<VALUE2>,
        DataTypeOf<this>,
        CombinedOptionality<CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>, OptionalityOf<VALUE2>>
    >
    substring(start: unknown, end: unknown): unknown {
        return newSqlOperation2ValueSource('substring', this, start, end, computedTextClassOf(typeClassOf(this), this), getOptionalType3(this, start, end))
    }
    /**
     * As `replaceAll`, but gives the receiver unchanged when `findString` or `replaceWith` is missing: null,
     * undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllIfValue(
        findString: string | null | undefined,
        replaceWith: string | null | undefined,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * As `replaceAll`, but gives the receiver unchanged when `findString` or `replaceWith` is missing: null,
     * undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllIfValue<VALUE2 extends StringOperand>(
        findString: string | null | undefined,
        replaceWith: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * As `replaceAll`, but gives the receiver unchanged when `findString` or `replaceWith` is missing: null,
     * undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllIfValue<VALUE extends StringOperand>(
        findString: VALUE,
        replaceWith: string | null | undefined,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    replaceAllIfValue(findString: unknown, replaceWith: unknown): unknown {
        return newSqlOperation2ValueSourceIfValueOrIgnore(
            'replaceAll',
            this,
            findString,
            replaceWith,
            computedTextClassOf(typeClassOf(this), this, replaceWith),
            getOptionalType3(this, findString, replaceWith),
        )
    }
    /**
     * The text with every occurrence of `findString` replaced by `replaceWith`: `replace(<this>, <findString>,
     * <replaceWith>)`.
     *
     * It is case-sensitive: on SQL Server and Oracle, whose `replace` follows the collation, it forces the
     * connection's `replaceCollation`, a binary collation by default.
     */
    replaceAll(findString: string, replaceWith: string): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The text with every occurrence of `findString` replaced by `replaceWith`: `replace(<this>, <findString>,
     * <replaceWith>)`.
     *
     * It is case-sensitive: on SQL Server and Oracle, whose `replace` follows the collation, it forces the
     * connection's `replaceCollation`, a binary collation by default.
     */
    replaceAll<VALUE2 extends StringOperand>(
        findString: string,
        replaceWith: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * The text with every occurrence of `findString` replaced by `replaceWith`: `replace(<this>, <findString>,
     * <replaceWith>)`.
     *
     * It is case-sensitive: on SQL Server and Oracle, whose `replace` follows the collation, it forces the
     * connection's `replaceCollation`, a binary collation by default.
     */
    replaceAll<VALUE extends StringOperand>(
        findString: VALUE,
        replaceWith: string,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /**
     * The text with every occurrence of `findString` replaced by `replaceWith`: `replace(<this>, <findString>,
     * <replaceWith>)`.
     *
     * It is case-sensitive: on SQL Server and Oracle, whose `replace` follows the collation, it forces the
     * connection's `replaceCollation`, a binary collation by default.
     */
    replaceAll<VALUE extends StringOperand, VALUE2 extends StringOperand>(
        findString: VALUE,
        replaceWith: VALUE2,
    ): ValueSource<
        SourceOf<this> | SourceOf<VALUE> | SourceOf<VALUE2>,
        DataTypeOf<this>,
        CombinedOptionality<CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>, OptionalityOf<VALUE2>>
    >
    replaceAll(findString: unknown, replaceWith: unknown): unknown {
        return newSqlOperation2ValueSource(
            'replaceAll',
            this,
            findString,
            replaceWith,
            computedTextClassOf(typeClassOf(this), this, replaceWith),
            getOptionalType3(this, findString, replaceWith),
        )
    }
    /**
     * As `replaceAllInsensitive`, but gives the receiver unchanged when `findString` or `replaceWith` is
     * missing: null, undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllInsensitiveIfValue(
        findString: string | null | undefined,
        replaceWith: string | null | undefined,
    ): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * As `replaceAllInsensitive`, but gives the receiver unchanged when `findString` or `replaceWith` is
     * missing: null, undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllInsensitiveIfValue<VALUE2 extends StringOperand>(
        findString: string | null | undefined,
        replaceWith: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * As `replaceAllInsensitive`, but gives the receiver unchanged when `findString` or `replaceWith` is
     * missing: null, undefined or an empty string (unless the connection allows empty strings).
     */
    replaceAllInsensitiveIfValue<VALUE extends StringOperand>(
        findString: VALUE,
        replaceWith: string | null | undefined,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    replaceAllInsensitiveIfValue(findString: unknown, replaceWith: unknown): unknown {
        return newSqlOperation2ValueSourceIfValueOrIgnore(
            'replaceAllInsensitive',
            this,
            findString,
            replaceWith,
            computedTextClassOf(typeClassOf(this), this, replaceWith),
            getOptionalType3(this, findString, replaceWith),
        )
    }
    /**
     * As `replaceAll`, ignoring case when it looks for `findString`.
     *
     * On PostgreSQL it writes `regexp_replace(..., 'gi')`, which ignores only case; on MySQL and MariaDB
     * `regexp_replace` with the connection's `insensitiveCollation` when it has one; on SQL Server and Oracle
     * `replace` under a case-insensitive collation. On SQLite it calls the function of the library
     * `tsq_ci_replace` with `libraryFunctions` installed, and without it it is the case-sensitive `replace`.
     */
    replaceAllInsensitive(findString: string, replaceWith: string): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * As `replaceAll`, ignoring case when it looks for `findString`.
     *
     * On PostgreSQL it writes `regexp_replace(..., 'gi')`, which ignores only case; on MySQL and MariaDB
     * `regexp_replace` with the connection's `insensitiveCollation` when it has one; on SQL Server and Oracle
     * `replace` under a case-insensitive collation. On SQLite it calls the function of the library
     * `tsq_ci_replace` with `libraryFunctions` installed, and without it it is the case-sensitive `replace`.
     */
    replaceAllInsensitive<VALUE2 extends StringOperand>(
        findString: string,
        replaceWith: VALUE2,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE2>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE2>>>
    /**
     * As `replaceAll`, ignoring case when it looks for `findString`.
     *
     * On PostgreSQL it writes `regexp_replace(..., 'gi')`, which ignores only case; on MySQL and MariaDB
     * `regexp_replace` with the connection's `insensitiveCollation` when it has one; on SQL Server and Oracle
     * `replace` under a case-insensitive collation. On SQLite it calls the function of the library
     * `tsq_ci_replace` with `libraryFunctions` installed, and without it it is the case-sensitive `replace`.
     */
    replaceAllInsensitive<VALUE extends StringOperand>(
        findString: VALUE,
        replaceWith: string,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    /**
     * As `replaceAll`, ignoring case when it looks for `findString`.
     *
     * On PostgreSQL it writes `regexp_replace(..., 'gi')`, which ignores only case; on MySQL and MariaDB
     * `regexp_replace` with the connection's `insensitiveCollation` when it has one; on SQL Server and Oracle
     * `replace` under a case-insensitive collation. On SQLite it calls the function of the library
     * `tsq_ci_replace` with `libraryFunctions` installed, and without it it is the case-sensitive `replace`.
     */
    replaceAllInsensitive<VALUE extends StringOperand, VALUE2 extends StringOperand>(
        findString: VALUE,
        replaceWith: VALUE2,
    ): ValueSource<
        SourceOf<this> | SourceOf<VALUE> | SourceOf<VALUE2>,
        DataTypeOf<this>,
        CombinedOptionality<CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>, OptionalityOf<VALUE2>>
    >
    replaceAllInsensitive(findString: unknown, replaceWith: unknown): unknown {
        return newSqlOperation2ValueSource(
            'replaceAllInsensitive',
            this,
            findString,
            replaceWith,
            computedTextClassOf(typeClassOf(this), this, replaceWith),
            getOptionalType3(this, findString, replaceWith),
        )
    }
}

/** A text, a JavaScript string */
export abstract class StringType extends StringsType<string> {
    static override readonly type = 'string'
    static override readonly sqlDataType: SqlDataType = stringSqlDataType
    declare [typeName]: 'type:string:'
    declare [operandTypeName]: 'type:string:'
}
