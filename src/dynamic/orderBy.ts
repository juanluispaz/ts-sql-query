import type { PrimitiveValue, TerminalValue, TerminalValueObject, NonValueObject } from '../vocabulary/objectTypes.js'
import type { Dnum } from '../typeSystem/decimals.js'
import type { OrderByMode } from '../expressions/select.js'

export type { OrderByMode }

type PropertyOf<MODEL, K extends keyof NonNullable<MODEL>> = NonNullable<NonNullable<MODEL>[K]>
type OrderableLeafPaths<MODEL> = OrderableLeafPaths1<MODEL>
type OrderableLeafPaths1<MODEL> = [NonNullable<MODEL>] extends [TerminalValue]
    ? never
    : {
          [K in keyof NonNullable<MODEL> & string]: PropertyOf<MODEL, K> extends Dnum
              ? K
              : PropertyOf<MODEL, K> extends NonValueObject
                ? never
                : PropertyOf<MODEL, K> extends PrimitiveValue | TerminalValueObject
                  ? K
                  : `${K}.${OrderableLeafPaths2<PropertyOf<MODEL, K>> & string}`
      }[keyof NonNullable<MODEL> & string]
type OrderableLeafPaths2<MODEL> = [NonNullable<MODEL>] extends [TerminalValue]
    ? never
    : {
          [K in keyof NonNullable<MODEL> & string]: PropertyOf<MODEL, K> extends Dnum
              ? K
              : PropertyOf<MODEL, K> extends NonValueObject
                ? never
                : PropertyOf<MODEL, K> extends PrimitiveValue | TerminalValueObject
                  ? K
                  : `${K}.${OrderableLeafPaths3<PropertyOf<MODEL, K>> & string}`
      }[keyof NonNullable<MODEL> & string]
type OrderableLeafPaths3<MODEL> = [NonNullable<MODEL>] extends [TerminalValue]
    ? never
    : {
          [K in keyof NonNullable<MODEL> & string]: PropertyOf<MODEL, K> extends Dnum
              ? K
              : PropertyOf<MODEL, K> extends NonValueObject
                ? never
                : PropertyOf<MODEL, K> extends PrimitiveValue | TerminalValueObject
                  ? K
                  : `${K}.${OrderableLeafPaths4<PropertyOf<MODEL, K>> & string}`
      }[keyof NonNullable<MODEL> & string]
type OrderableLeafPaths4<MODEL> = [NonNullable<MODEL>] extends [TerminalValue]
    ? never
    : {
          [K in keyof NonNullable<MODEL> & string]: PropertyOf<MODEL, K> extends Dnum
              ? K
              : PropertyOf<MODEL, K> extends NonValueObject
                ? never
                : PropertyOf<MODEL, K> extends PrimitiveValue | TerminalValueObject
                  ? K
                  : `${K}.${OrderableLeafPaths5<PropertyOf<MODEL, K>> & string}`
      }[keyof NonNullable<MODEL> & string]
type OrderableLeafPaths5<MODEL> = [NonNullable<MODEL>] extends [TerminalValue]
    ? never
    : {
          [K in keyof NonNullable<MODEL> & string]: PropertyOf<MODEL, K> extends Dnum
              ? K
              : PropertyOf<MODEL, K> extends NonValueObject
                ? never
                : PropertyOf<MODEL, K> extends PrimitiveValue | TerminalValueObject
                  ? K
                  : never
      }[keyof NonNullable<MODEL> & string]

/**
 * One clause of an order for `orderByFromString`, checked against an interface of yours: the path of a property that
 * holds a value, optionally followed by a mode, like `'company.name asc nulls last'`. A nested object as a whole and an
 * array aren't accepted; a `Dnum` is. For several columns, join an array of clauses with `', '`
 */
export type OrderByForModel<MODEL> = `${OrderableLeafPaths<MODEL>}` | `${OrderableLeafPaths<MODEL>} ${OrderByMode}`
