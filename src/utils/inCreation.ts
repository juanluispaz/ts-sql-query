/** An object while it is created: its fields can be written */
export type InCreation<T> = { -readonly [K in keyof T]: T[K] }

/** The object as it is while it is created: only where its creation is finished */
export function __inCreation<T extends object>(value: T): InCreation<T> {
    return value
}
