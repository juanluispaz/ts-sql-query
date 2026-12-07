/**
 * An option of Temporal given as text (a mode of rounding), read as Temporal reads it: with ToString, so
 * `{ toString() { return 'floor' } }` is the mode `floor`
 */
export function temporalOptionText(value: unknown): string {
    return String(value)
}
