import type { DefaultTypeAdapter, TypeAdapter, TypeAdapterValueToDBContext } from '../../typeAdapters/TypeAdapter.js'
import { keptByValueWhenNull } from '../../typeAdapters/adapterQuestions.js'
import { oracleDateParam } from '../../queryRunners/oracle/oracleParamMetadata.js'
import { temporalFieldsOf } from '../../typeSystem/sqlFamilyQuestions.js'

/**
 * Declares a `localDateTime` or a `localTime` column that Oracle stores in a `DATE`, which holds the date and the time
 * to the second. Oracle's `extract` reads a `DATE` as a date without time (ORA-30076 for the hour, the minute and the
 * second) and `to_char` has no fraction of a second for it (ORA-01821), so the methods that read the time
 * (`getHours`, `getMinutes`, `getSeconds`, `getMilliseconds`) write the column, or a value made from it (`max`, `min`,
 * `nullIfValue`, an inline select), as `cast(<column> as timestamp)`, the same digits with the fraction at zero, and
 * `getTime` counts the `DATE` itself. `valueWhenNull` with a value of another type writes
 * `nvl(cast(<column> as timestamp), …)`, a TIMESTAMP; of two of them, it stays a `DATE`. Everywhere else the column
 * is written as it is. The values sent and received are not changed. On a column of any other type it does nothing.
 */
export class OracleDateAsTimestampTypeAdapter implements TypeAdapter {
    static {
        // Defined here and not as a method, so the public declaration of the class doesn't show it
        Object.defineProperty(this.prototype, keptByValueWhenNull, { value: keptOnlyWithAnotherOracleDate })
    }
    /**
     * Marks a parameter of the column sent as a localDateTime or a localTime as one of a DATE: the query runner sends a
     * value without a fraction of a second as a DATE, so an index of the column can be used, and one with a fraction
     * as a TIMESTAMP, which keeps it in the comparison. The value isn't changed
     */
    transformValueToDB(value: unknown, context: TypeAdapterValueToDBContext, next: DefaultTypeAdapter): unknown {
        const result = next.transformValueToDB(value, context)
        if (temporalFieldsOf(context.requestedType) === 'timestamp' || temporalFieldsOf(context.requestedType) === 'time') {
            context.setMetadata(oracleDateParam, true)
        }
        return result
    }
}

/**
 * Oracle's nvl has the type of its first operand: with a fallback of another type, the SQL builder writes the column as
 * a timestamp there, so the result of `valueWhenNull` is a TIMESTAMP and doesn't keep this adapter; with a fallback that
 * has it too, it stays a DATE
 */
function keptOnlyWithAnotherOracleDate(fallbackAdapter: TypeAdapter | undefined): boolean {
    return fallbackAdapter instanceof OracleDateAsTimestampTypeAdapter
}
