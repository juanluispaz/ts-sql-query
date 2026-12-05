import type { TsSqlDatabaseErrorNumber, TsSqlErrorReason } from '../../TsSqlError.js'

/** Gives the reason with the number of the error of the database, or the reason as it is when there is no number. */
export function withDatabaseErrorNumber(reason: TsSqlErrorReason, databaseErrorNumber: TsSqlDatabaseErrorNumber | undefined): TsSqlErrorReason {
    if (databaseErrorNumber === undefined) {
        return reason
    }
    return { ...reason, databaseErrorNumber } as TsSqlErrorReason
}

/** Gives the number written in the text, or `undefined` when there is no text or it isn't a finite number. */
export function numberValue(value: string | undefined): number | undefined {
    if (value === undefined) {
        return undefined
    }
    const number = Number(value)
    return Number.isFinite(number) ? number : undefined
}
