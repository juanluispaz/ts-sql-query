/**
 * The text postgres.js sends for a setting of the session when it connects, `'' + value`, or undefined for a value it
 * doesn't send: a falsy one (`''`, `0`, `false`, `null`, `undefined`), which leaves the setting as the database has it
 * (`startup` in src/protocol.js of postgres.js)
 */
export function postgresJsSettingSent(value: unknown): string | undefined {
    return value ? '' + value : undefined
}
