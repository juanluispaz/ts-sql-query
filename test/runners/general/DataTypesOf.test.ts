// `of` makes a data type of a family of the library, with its type name. Called on anything else (a class of the user
// that extends a family, with or without its own static type, a data type of the library, a class `of` made) it makes
// nothing and is rejected with INVALID_CONFIGURATION: such a class has no `of` (the types of the classes of the library
// don't offer it; a class of the user inherits the one of its family).

import { describe, expect, test } from '../../lib/testRunner.js'
import {
    AdditiveType,
    ArithmeticType,
    ComparableType,
    DecimalsType,
    DivisibleType,
    DnumDecimalsType,
    DurationsType,
    EnumType,
    EqualableType,
    InstantsType,
    IntegersType,
    IntType,
    LocalDatesType,
    LocalDateTimesType,
    LocalTimesType,
    MultipliableType,
    PlainDatesType,
    PlainDateTimesType,
    PlainMonthDaysType,
    PlainTimesType,
    PlainYearMonthsType,
    RealsType,
    ScaledBigIntsType,
    TsSqlError,
    UuidsType,
    ZonedDateTimesType,
} from '#ts-sql-query'

// A class of the user with a type name of its own
abstract class QuantityType extends IntegersType<number, 'Quantity'> {
    static override readonly type = 'Quantity'
}

// A class of the user that doesn't say its type name: its name is the one of its class
abstract class RatioType extends RealsType<number, 'Ratio'> {}

/** The reason of the error `make` throws, or 'no error' */
function reasonOf(make: () => unknown): unknown {
    try {
        make()
    } catch (error) {
        return error instanceof TsSqlError ? error.errorReason : error
    }
    return 'no error'
}

/** `of` as a call of the class given, whatever its type says */
function ofOf(dataType: object): (typeName: string, ...options: unknown[]) => unknown {
    const of: unknown = Reflect.get(dataType, 'of')
    if (typeof of !== 'function') {
        throw new Error('The class has no of at run time')
    }
    return (typeName, ...options) => Reflect.apply(of, dataType, [typeName, ...options])
}

describe('DataTypesOf', () => {
    test('every-family-of-the-library-makes-a-data-type-of-a-type-name', () => {
        const families: ReadonlyArray<readonly [object, readonly unknown[]]> = [
            [EqualableType, []],
            [ComparableType, []],
            [ArithmeticType, []],
            [AdditiveType, []],
            [MultipliableType, []],
            [IntegersType, []],
            [DivisibleType, []],
            [RealsType, []],
            [DecimalsType, []],
            [DnumDecimalsType, []],
            [ScaledBigIntsType, [2]],
            [EnumType, [['a', 'b']]],
            [UuidsType, []],
            [DurationsType, []],
            [InstantsType, []],
            [ZonedDateTimesType, []],
            [LocalDatesType, []],
            [LocalTimesType, []],
            [LocalDateTimesType, []],
            [PlainDatesType, []],
            [PlainTimesType, []],
            [PlainDateTimesType, []],
            [PlainYearMonthsType, []],
            [PlainMonthDaysType, []],
        ]
        for (const [family, options] of families) {
            const made = ofOf(family)('DataTypesOfMade', ...options)
            expect(Reflect.get(Object(made), 'type')).toBe('DataTypesOfMade')
            expect(Object.getPrototypeOf(made)).toBe(family)
        }
    })

    test('a-class-of-the-user-with-its-type-has-no-of', () => {
        expect(reasonOf(() => ofOf(QuantityType)('Units'))).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'of', value: 'Quantity' })
    })

    test('a-class-of-the-user-without-its-type-has-no-of', () => {
        expect(reasonOf(() => ofOf(RatioType)('Units'))).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'of', value: 'RatioType' })
    })

    test('a-data-type-of-the-library-has-no-of', () => {
        expect(reasonOf(() => ofOf(IntType)('Units'))).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'of', value: 'int' })
    })

    test('a-data-type-made-by-of-has-no-of', () => {
        const made = IntegersType.of<number, 'DataTypesOfUnits'>('DataTypesOfUnits')
        expect(reasonOf(() => ofOf(made)('Other'))).toEqual({ reason: 'INVALID_CONFIGURATION', name: 'of', value: 'DataTypesOfUnits' })
    })
})
