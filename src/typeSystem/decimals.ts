import type { DataTypeClass } from './dataTypeClass.js'
import type { SqlDataType } from '../sqlDataTypes/SqlDataType.js'
import { MultipliableTypeWithoutOf } from './numeric.js'
import { decimalSqlDataType } from './numericSqlDataTypes.js'
import { computedTypeClassOf } from '../nodes/dataTypeClassOf.js'
import { operation0, operation1 } from '../nodes/operations.js'
import type { NumberOperand, OptionalityOf, SourceOf, DataTypeOf, ValueSource, DataTypeOfClass } from './base.js'
import type { CombinedOptionality } from './valueSource.js'
import { arithmeticOperandClass } from './dataTypeClasses.js'
import { DoubleType, IntType } from './number.js'
import { ofFamily } from './dataTypeOfName.js'
import type { OfFamily, WithoutOf } from './dataTypeOfName.js'

/**
 * The family of the exact decimal numbers: the value keeps every digit; a computation that can't be exact gives a
 * double. Its data types are stringDecimal and the ones of the user; a decimal of a library extends it. A data type of
 * the user extends it with its type name, sent and read as its text:
 * `class PriceType extends DecimalsType<Price, 'Price'> { static override readonly type = 'Price' }`
 */
export abstract class DecimalsType<VALUE_TYPE, TYPE_NAME extends string> extends MultipliableTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE, TYPE_NAME extends string>(typeName: TYPE_NAME) => DataTypeOfClass<DecimalsType<VALUE_TYPE, TYPE_NAME>>
    static override readonly sqlDataType: SqlDataType | undefined = decimalSqlDataType

    /**
     * A number of JavaScript given to an arithmetic operation of an exact decimal (the decimals of `roundn`, the exponent
     * of `power`, ...) is an int when it is an integer and a double otherwise; a decimal is given as its text
     */
    static [arithmeticOperandClass](value: unknown): DataTypeClass | undefined {
        if (typeof value === 'number') {
            return Number.isInteger(value) ? IntType : DoubleType
        }
        return undefined
    }

    /**
     * The smallest integer greater than or equal to the number, `ceil(x)` (`ceiling` on SQL Server), of the same data
     * type: exact
     */
    ceil(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    ceil(): unknown {
        return operation0(this, 'ceil', computedTypeClassOf(this))
    }
    /** The greatest integer less than or equal to the number, `floor(x)`, of the same data type: exact */
    floor(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    floor(): unknown {
        return operation0(this, 'floor', computedTypeClassOf(this))
    }
    /**
     * The number rounded to the nearest integer, `round(x)`, of the same data type: exact; ties go away from zero (2.5
     * gives 3, -2.5 gives -3)
     */
    round(): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    round(): unknown {
        return operation0(this, 'round', computedTypeClassOf(this))
    }

    /** e raised to the number, `exp(x)`, as a double: it can't be exact */
    exp(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    exp(): unknown {
        return operation0(this, 'exp', DoubleType)
    }
    /** The natural logarithm (base e) of the number, `ln(x)`, as a double: it can't be exact */
    ln(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    ln(): unknown {
        return operation0(this, 'ln', DoubleType)
    }
    /** The logarithm in base 10 of the number, as a double: it can't be exact */
    log10(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    log10(): unknown {
        return operation0(this, 'log10', DoubleType)
    }
    /** The square root of the number, `sqrt(x)`, as a double: it can't be exact */
    sqrt(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    sqrt(): unknown {
        return operation0(this, 'sqrt', DoubleType)
    }
    /**
     * The cube root of the number, as a double: it can't be exact; a negative number has one too: it is written
     * as `sign(x) * power(abs(x), 1.0e0 / 3.0e0)`
     */
    cbrt(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    cbrt(): unknown {
        return operation0(this, 'cbrt', DoubleType)
    }
    /** The arc cosine of the number, in radians, `acos(x)`, as a double: it can't be exact */
    acos(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    acos(): unknown {
        return operation0(this, 'acos', DoubleType)
    }
    /** The arc sine of the number, in radians, `asin(x)`, as a double: it can't be exact */
    asin(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    asin(): unknown {
        return operation0(this, 'asin', DoubleType)
    }
    /** The arc tangent of the number, in radians, `atan(x)`, as a double: it can't be exact */
    atan(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    atan(): unknown {
        return operation0(this, 'atan', DoubleType)
    }
    /** The cosine of the number, an angle in radians, `cos(x)`, as a double: it can't be exact */
    cos(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    cos(): unknown {
        return operation0(this, 'cos', DoubleType)
    }
    /** The cotangent of the number, an angle in radians, `cot(x)`, as a double: it can't be exact */
    cot(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    cot(): unknown {
        return operation0(this, 'cot', DoubleType)
    }
    /** The sine of the number, an angle in radians, `sin(x)`, as a double: it can't be exact */
    sin(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    sin(): unknown {
        return operation0(this, 'sin', DoubleType)
    }
    /** The tangent of the number, an angle in radians, `tan(x)`, as a double: it can't be exact */
    tan(): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    tan(): unknown {
        return operation0(this, 'tan', DoubleType)
    }
    /**
     * The number raised to the power given, `power(x, value)`, as a double: it can't be exact; null when either is null
     */
    power(value: number): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    /**
     * The number raised to the power given, `power(x, value)`, as a double: it can't be exact; null when either is null
     */
    power<VALUE extends NumberOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DoubleType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    power(value: unknown): unknown {
        return operation1(this, 'power', value, DoubleType)
    }
    /**
     * The logarithm of the number in the base given, `log(base, x)` (`log(x, base)` on SQL Server), as a double: it
     * can't be exact; null when either is null
     */
    logn(value: number): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    /**
     * The logarithm of the number in the base given, `log(base, x)` (`log(x, base)` on SQL Server), as a double: it
     * can't be exact; null when either is null
     */
    logn<VALUE extends NumberOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DoubleType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    logn(value: unknown): unknown {
        return operation1(this, 'logn', value, DoubleType)
    }
    /**
     * The number rounded to the decimals given, `round(x, decimals)`, of the same data type: exact; ties go away from
     * zero. A number of decimals given with a fraction is rounded to an integer; null when either is null
     */
    roundn(value: number): ValueSource<SourceOf<this>, DataTypeOf<this>, OptionalityOf<this>>
    /**
     * The number rounded to the decimals given, `round(x, decimals)`, of the same data type: exact; ties go away from
     * zero. A number of decimals given with a fraction is rounded to an integer; null when either is null
     */
    roundn<VALUE extends NumberOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DataTypeOf<this>, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    roundn(value: unknown): unknown {
        return operation1(this, 'roundn', value, computedTypeClassOf(this))
    }
    /**
     * The arc tangent of the number divided by the one given, `atan2(x, value)` (`atn2` on SQL Server), in radians and
     * in the quadrant of the signs of both, as a double: it can't be exact; null when either is null
     */
    atan2(value: number): ValueSource<SourceOf<this>, DoubleType, OptionalityOf<this>>
    /**
     * The arc tangent of the number divided by the one given, `atan2(x, value)` (`atn2` on SQL Server), in radians and
     * in the quadrant of the signs of both, as a double: it can't be exact; null when either is null
     */
    atan2<VALUE extends NumberOperand>(
        value: VALUE,
    ): ValueSource<SourceOf<this> | SourceOf<VALUE>, DoubleType, CombinedOptionality<OptionalityOf<this>, OptionalityOf<VALUE>>>
    atan2(value: unknown): unknown {
        return operation1(this, 'atan2', value, DoubleType)
    }
}

export const DecimalsTypeWithoutOf: WithoutOf<typeof DecimalsType> &
    (abstract new <VALUE_TYPE, TYPE_NAME extends string>() => DecimalsType<VALUE_TYPE, TYPE_NAME>) = DecimalsType

/** An exact decimal number that the library delivers as its text, a JavaScript string */
export abstract class StringDecimalType extends DecimalsTypeWithoutOf<string, 'stringDecimal'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'stringDecimal'
}

/**
 * An exact decimal as dnum (https://github.com/bpierre/dnum) keeps it: the integer of its digits and the number of its
 * decimals, `[12345n, 2]` is 123.45. It is the type of dnum, written here so the library doesn't depend on it: the
 * values of dnum are of this type and the ones of the library can be given to its functions
 */
export type Dnum = readonly [value: bigint, decimals: number]

/**
 * The family of the exact decimals the library delivers as a dnum (`Dnum`, https://github.com/bpierre/dnum), the
 * integer of its digits and the number of its decimals: an exact decimal (DecimalsType), sent as its text. Its data
 * types are dnumDecimal and the ones of the user, with its type name:
 * `class PriceType extends DnumDecimalsType<Price, 'Price'> { static override readonly type = 'Price' }`
 */
export abstract class DnumDecimalsType<VALUE_TYPE extends Dnum, TYPE_NAME extends string> extends DecimalsTypeWithoutOf<VALUE_TYPE, TYPE_NAME> {
    static override readonly [ofFamily]: OfFamily | undefined = this
    /** The data type of a value of a type of yours of this family, of that type name, for a specific use (see EqualableType.of) */
    declare static readonly of: <VALUE_TYPE extends Dnum, TYPE_NAME extends string>(
        typeName: TYPE_NAME,
    ) => DataTypeOfClass<DnumDecimalsType<VALUE_TYPE, TYPE_NAME>>
}

export const DnumDecimalsTypeWithoutOf: WithoutOf<typeof DnumDecimalsType> &
    (abstract new <VALUE_TYPE extends Dnum, TYPE_NAME extends string>() => DnumDecimalsType<VALUE_TYPE, TYPE_NAME>) = DnumDecimalsType

/** An exact decimal number that the library delivers as a dnum (`Dnum`): the integer of its digits and its decimals */
export abstract class DnumDecimalType extends DnumDecimalsTypeWithoutOf<Dnum, 'dnumDecimal'> {
    static override readonly [ofFamily]: OfFamily | undefined = undefined
    static override readonly type = 'dnumDecimal'
}
